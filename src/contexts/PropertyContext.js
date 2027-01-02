import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from './AuthContext';
import { computeSplits, computeFlatSplitByHeadcount, usesFlatSplit } from '../lib/billSplit';
import { computeRentForPeriod, ratesOverlap, findOverlappingRate } from '../lib/rentCalc';
import {
  earliestGenerationMonthForProperty,
  buildGenerationPeriods,
  buildDatedPeriods,
  nextPerTenantRentStartDate,
} from '../lib/rentGeneration';
import { formatLocalDate, todayLocal } from '../lib/dates';
import { EntitlementError } from '../lib/entitlements';

const PropertyContext = createContext();

export const useProperties = () => {
  const context = useContext(PropertyContext);
  if (!context) {
    throw new Error('useProperties must be used within a PropertyProvider');
  }
  return context;
};

export const PropertyProvider = ({ children }) => {
  const { user } = useAuth();
  const [properties, setProperties] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [bills, setBills] = useState([]);
  const [billSplits, setBillSplits] = useState([]);
  // CHR-21: negotiated absence adjustments, one row per (bill, tenant).
  const [billSplitExceptions, setBillSplitExceptions] = useState([]);
  const [rentRates, setRentRates] = useState([]);
  const [landlordSettings, setLandlordSettings] = useState({ notify_overdue: true, notify_rent: true, arrears_autopilot_enabled: false });
  const [loading, setLoading] = useState(Boolean(user));
  const [error, setError] = useState(null);
  // Set when a plan limit blocks an action; the global UpgradeModal renders
  // from this. Cleared on dismiss.
  const [entitlementBlock, setEntitlementBlock] = useState(null);

  // The single client-side gate for plan limits. The RPC is the enforcement
  // point (server-side, security definer); this helper calls it at the
  // moment of the action, and on a block both surfaces the upgrade modal
  // and throws so the calling flow stops. Applied to the three PRD-named
  // actions only: property create, tenant create, bill create. The
  // automatic rent-bill catch-up is deliberately not gated — charging rent
  // that's already owed is core behavior, not new usage.
  const requireEntitlement = async (key) => {
    const { data, error: rpcError } = await supabase.rpc('check_entitlement', { p_key: key });
    if (rpcError) throw rpcError;
    if (!data?.allowed) {
      setEntitlementBlock(data);
      throw new EntitlementError(data);
    }
    return data;
  };

  const clearEntitlementBlock = () => setEntitlementBlock(null);

  // Retried once, transparently, for a known-transient Supabase condition:
  // PostgREST validates a JWT's `iat` against its own server clock,
  // separate from the Auth (GoTrue) service that minted it. Right after a
  // fresh sign-in the token is closest to its own `iat`, so any drift
  // between the two backend services' clocks can surface as
  // "JWT issued at future" for PostgREST requests fired in that narrow
  // window — it isn't a real problem with the session and normally clears
  // within a second or two, so surfacing it as a hard error the user can't
  // act on (beyond clicking Try Again themselves) is worse than a silent
  // retry.
  const isClockSkewError = (err) => /issued at future/i.test(err?.message || '');

  const refresh = useCallback(async (isRetry = false) => {
    if (!user) {
      setProperties([]);
      setTenants([]);
      setBills([]);
      setBillSplits([]);
      setBillSplitExceptions([]);
      setRentRates([]);
      setLandlordSettings({ notify_overdue: true, notify_rent: true, arrears_autopilot_enabled: false });
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [
        { data: propertiesData, error: propertiesError },
        { data: tenantsData, error: tenantsError },
        { data: billsData, error: billsError },
        { data: billSplitsData, error: billSplitsError },
        { data: billSplitExceptionsData, error: billSplitExceptionsError },
        { data: rentRatesData, error: rentRatesError },
        { data: settingsData },
      ] = await Promise.all([
        supabase.from('properties').select('*').order('created_at', { ascending: false }),
        supabase.from('tenants').select('*').order('created_at', { ascending: false }),
        supabase.from('bills').select('*').order('created_at', { ascending: false }),
        supabase.from('bill_splits').select('*'),
        supabase.from('bill_split_exceptions').select('*'),
        supabase.from('rent_rates').select('*').order('effective_from', { ascending: true }),
        supabase.from('landlord_settings').select('*').maybeSingle(),
      ]);

      if (propertiesError) throw propertiesError;
      if (tenantsError) throw tenantsError;
      if (billsError) throw billsError;
      if (billSplitsError) throw billSplitsError;
      if (billSplitExceptionsError) throw billSplitExceptionsError;
      if (rentRatesError) throw rentRatesError;

      setProperties(propertiesData ?? []);
      setTenants(tenantsData ?? []);
      setBills(billsData ?? []);
      setBillSplits(billSplitsData ?? []);
      setBillSplitExceptions(billSplitExceptionsData ?? []);
      setRentRates(rentRatesData ?? []);
      // No row yet just means the landlord never changed the defaults —
      // both toggles default to on until explicitly changed.
      const settings = settingsData ?? { notify_overdue: true, notify_rent: true, arrears_autopilot_enabled: false };
      setLandlordSettings(settings);

      // Catch up on any rent that should have been generated since last
      // login — passes the just-fetched arrays directly rather than reading
      // state, since setX() above hasn't landed in this closure yet.
      await generateDueRentBills({
        properties: propertiesData ?? [],
        tenants: tenantsData ?? [],
        bills: billsData ?? [],
        billSplits: billSplitsData ?? [],
        rentRates: rentRatesData ?? [],
        settings,
      });
      setLoading(false);
    } catch (err) {
      if (isClockSkewError(err) && !isRetry) {
        // Stay in the loading state and quietly retry once — no error
        // banner for a condition that clears itself before a real user
        // could act on it.
        setTimeout(() => refresh(true), 1500);
        return;
      }
      console.error('Failed to load property data:', err);
      setError(err.message || 'Failed to load your data');
      setLoading(false);
    }
    // generateDueRentBills (like every other helper in this file besides
    // refresh) is a plain function recreated each render, not memoized —
    // it's intentionally not in this dependency list, same as every other
    // context function this file calls without listing. Keyed on user?.id
    // rather than the user object itself: onAuthStateChange (AuthContext.js)
    // gives `user` a new object identity on every firing, even for the same
    // signed-in session — keying on the object would re-run this effect (and
    // its 6 parallel PostgREST queries) multiple times in quick succession
    // right at sign-in, which is exactly the highest-risk window for the
    // clock-skew condition above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const setNotifyOverdue = async (enabled) => {
    const { data, error } = await supabase
      .from('landlord_settings')
      .upsert({ landlord_id: user.id, notify_overdue: enabled }, { onConflict: 'landlord_id' })
      .select()
      .single();
    if (error) throw error;
    setLandlordSettings(data);
    return data;
  };

  const setNotifyRent = async (enabled) => {
    const { data, error } = await supabase
      .from('landlord_settings')
      .upsert({ landlord_id: user.id, notify_rent: enabled }, { onConflict: 'landlord_id' })
      .select()
      .single();
    if (error) throw error;
    setLandlordSettings(data);
    return data;
  };

  // CHR-41: one toggle unlocks the whole friendly→firm→final escalation
  // sequence going forward (Chris's call — not a per-stage approval). Off
  // by default; the send-overdue-reminders cron falls back to the single
  // original template when this is false, so opting out is a true no-op.
  const setArrearsAutopilot = async (enabled) => {
    const { data, error } = await supabase
      .from('landlord_settings')
      .upsert({ landlord_id: user.id, arrears_autopilot_enabled: enabled }, { onConflict: 'landlord_id' })
      .select()
      .single();
    if (error) throw error;
    setLandlordSettings(data);
    return data;
  };

  useEffect(() => {
    refresh();
  }, [refresh]);

  // CHR-34 Phase C: fire-and-forget Stripe quantity sync after property add/remove.
  // Only fires for active Stripe-managed subscriptions; no-ops silently for
  // free/manual accounts. Never throws — billing sync failures must not block
  // the landlord's core property management actions.
  const syncSubscriptionQuantity = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
      const anonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;
      // Fire-and-forget: we intentionally don't await or check the response.
      // The edge function is idempotent and Stripe is the source of truth.
      fetch(`${supabaseUrl}/functions/v1/sync-subscription-quantity`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
          apikey: anonKey,
        },
        body: JSON.stringify({}),
      }).catch(() => {
        // Swallow network errors — this is best-effort billing sync
      });
    } catch {
      // Never propagate — billing sync must not break property management
    }
  };

  const createProperty = async ({ name, address, description }) => {
    await requireEntitlement('max_properties');
    const { data, error } = await supabase
      .from('properties')
      .insert({ name, address, description, landlord_id: user.id })
      .select()
      .single();
    if (error) throw error;
    setProperties((prev) => [data, ...prev]);
    // Sync Stripe subscription quantity after adding a property
    syncSubscriptionQuantity();
    return data;
  };

  const updateProperty = async (propertyId, updates) => {
    const { data, error } = await supabase
      .from('properties')
      .update(updates)
      .eq('id', propertyId)
      .select()
      .single();
    if (error) throw error;
    setProperties((prev) => prev.map((p) => (p.id === propertyId ? data : p)));
    return data;
  };

  const deleteProperty = async (propertyId) => {
    // Tenants and bills cascade-delete at the DB, but their attachment files
    // live in storage and would orphan — remove those first.
    const attachmentPaths = bills
      .filter((b) => b.property_id === propertyId && b.attachment_path)
      .map((b) => b.attachment_path);
    if (attachmentPaths.length > 0) {
      await supabase.storage.from('bill-attachments').remove(attachmentPaths);
    }
    const { error } = await supabase.from('properties').delete().eq('id', propertyId);
    if (error) throw error;
    setProperties((prev) => prev.filter((p) => p.id !== propertyId));
    setTenants((prev) => prev.filter((t) => t.property_id !== propertyId));
    setBills((prev) => prev.filter((b) => b.property_id !== propertyId));
    // Sync Stripe subscription quantity after removing a property
    syncSubscriptionQuantity();
  };

  // Ground truth for "who's on this property right now" at a point in time,
  // used instead of the `tenants` closure wherever a roster-changing action
  // needs the up-to-date list within the same function call (see the comment
  // in createTenant below for why the closure can't be trusted there).
  const fetchTenantsForProperty = async (propertyId, fallbackRow) => {
    const { data, error } = await supabase.from('tenants').select('*').eq('property_id', propertyId);
    if (error || !data) return fallbackRow ? [fallbackRow] : [];
    return data;
  };

  // rentAmountCents/rentFrequency are optional — set on the tenant-create
  // form so a landlord does rent + tenant data entry in one pass. Inserted
  // directly (not via addRentRate) since this is always a tenant's first
  // rate: no overlap/auto-close logic needed, effective_from is just the
  // move-in date.
  const createTenant = async ({
    propertyId,
    name,
    email,
    phone,
    room,
    moveInDate,
    moveOutDate,
    fixedTermEnd,
    numberOfOccupants,
    rentAmountCents,
    rentFrequency,
  }) => {
    await requireEntitlement('max_active_tenants');
    const { data, error } = await supabase
      .from('tenants')
      .insert({
        property_id: propertyId,
        landlord_id: user.id,
        name,
        email: email || null,
        phone: phone || null,
        room,
        move_in_date: moveInDate,
        move_out_date: moveOutDate || null,
        fixed_term_end: fixedTermEnd || null,
        number_of_occupants: numberOfOccupants || 1,
      })
      .select()
      .single();
    if (error) throw error;

    if (rentAmountCents) {
      const { data: rate, error: rateError } = await supabase
        .from('rent_rates')
        .insert({
          tenant_id: data.id,
          landlord_id: user.id,
          amount_cents: rentAmountCents,
          frequency: rentFrequency || 'weekly',
          effective_from: moveInDate,
        })
        .select()
        .single();
      if (rateError) throw rateError;
      setRentRates((prev) => [...prev, rate]);
    }

    setTenants((prev) => [data, ...prev]);
    // Fetch the roster fresh rather than trusting this closure's `tenants` —
    // callers that create several tenants in one function call (loadSampleProperty)
    // would otherwise have each call race the previous one's still-pending
    // setTenants, since a long-running async function keeps its own frozen
    // reference to `tenants` for its whole execution regardless of re-renders.
    const currentRoster = await fetchTenantsForProperty(propertyId, data);
    await recalcUnlockedBillsForProperty(propertyId, currentRoster);
    return data;
  };

  const updateTenant = async (tenantId, updates) => {
    // Changing the lease end date always clears any reminder already sent
    // for the previous date — an extension gets its own fresh 4-weeks-out
    // reminder, it doesn't inherit "already reminded" from the old date.
    const payload =
      'fixed_term_end' in updates && !('lease_reminder_sent_at' in updates)
        ? { ...updates, lease_reminder_sent_at: null }
        : updates;
    const { data, error } = await supabase
      .from('tenants')
      .update(payload)
      .eq('id', tenantId)
      .select()
      .single();
    if (error) throw error;
    setTenants((prev) => prev.map((t) => (t.id === tenantId ? data : t)));

    // Round B: when a move_out_date is being set (or changed), auto-close
    // the tenant's open-ended rent rate to that date so it doesn't keep
    // generating charges past move-out. Only close rates that have no
    // effective_to yet (open-ended) and whose effective_from is on or before
    // the move-out date — a rate that starts after move-out is already
    // effectively dead and can be left for the landlord to tidy up.
    if (updates.move_out_date) {
      const openRate = rentRates.find(
        (r) => r.tenant_id === tenantId && !r.effective_to && r.effective_from <= updates.move_out_date
      );
      if (openRate) {
        const { data: closedRate, error: closeError } = await supabase
          .from('rent_rates')
          .update({ effective_to: updates.move_out_date })
          .eq('id', openRate.id)
          .select()
          .single();
        if (!closeError) {
          setRentRates((prev) => prev.map((r) => (r.id === openRate.id ? closedRate : r)));
        }
      }
    }

    // Reopening a settled archive must not recalculate historical bills.
    if (updates.closed_without_date_at === null) return data;
    const currentRoster = await fetchTenantsForProperty(data.property_id, data);
    await recalcUnlockedBillsForProperty(data.property_id, currentRoster);
    return data;
  };

  // A tenant with any bill history is never hard-deleted — their splits
  // reference them, and deleting the row would orphan that history (and,
  // pre-fix, silently rewrote already-paid amounts). They're archived
  // instead; only a tenant with zero bill history can be truly removed.
  const deleteTenant = async (tenantId) => {
    const hasHistory = billSplits.some((s) => s.tenant_id === tenantId);
    if (hasHistory) {
      return updateTenant(tenantId, { status: 'former' });
    }
    const tenant = tenants.find((t) => t.id === tenantId);
    const { error } = await supabase.from('tenants').delete().eq('id', tenantId);
    if (error) throw error;
    setTenants((prev) => prev.filter((t) => t.id !== tenantId));
    if (tenant) {
      const currentRoster = (await fetchTenantsForProperty(tenant.property_id)).filter((t) => t.id !== tenantId);
      await recalcUnlockedBillsForProperty(tenant.property_id, currentRoster);
    }
    return null;
  };

  const reactivateTenant = async (tenantId) => {
    const archived = tenants.find(t => t.id === tenantId)?.closed_without_date_at;
    return updateTenant(tenantId, archived ? { status: 'active', closed_without_date_at: null } : { status: 'active' });
  };

  // Round 2 (partial payment + carry-forward): a tenant's true unresolved
  // remainder across every not-yet-transferred, not-fully-paid UTILITY split
  // they have — carried_forward_into_split_id null means it hasn't already
  // been rolled into a later bill (never double-count the same shortfall
  // twice). Deliberately scoped to utility<->utility only, matching Chris's
  // exact water-bill scenario — rent arrears never roll into a utility
  // bill's carry-forward (or vice versa; insertRentBillRow doesn't call
  // this at all), so a tenant's rent and utility obligations are never
  // conflated into one number on a bill they didn't ask to see that on.
  const unresolvedUtilitySplitsForTenant = (tenantId) =>
    billSplits.filter((s) => {
      if (s.tenant_id !== tenantId || s.payment_reported_at || s.carried_forward_into_split_id || s.status === 'paid') return false;
      const bill = bills.find((b) => b.id === s.bill_id);
      return bill?.bill_type !== 'rent';
    });

  const unresolvedRemainderForTenant = (tenantId) =>
    unresolvedUtilitySplitsForTenant(tenantId).reduce(
      (sum, s) => sum + (Number(s.owed_amount) - Number(s.amount_paid || 0)),
      0
    );

  const sourceSplitIdsForTenant = (tenantId) => unresolvedUtilitySplitsForTenant(tenantId).map((s) => s.id);

  // Used by createBillWithSplits (utility bills only — see
  // unresolvedRemainderForTenant): tags each source split that contributed a
  // carry-forward remainder with the new split's id — an auditable "this old
  // shortfall now lives in bill X" trail so it can never be swept into a
  // third bill. Must run against the pre-insert billSplits snapshot (passed
  // as sourceIdsByTenant), since the just-inserted splits themselves would
  // otherwise match the same "unresolved" filter.
  const tagCarriedForwardSources = async (newSplits, sourceIdsByTenant) => {
    const sourceIdToNewSplitId = new Map();
    for (const newSplit of newSplits) {
      if (!(newSplit.carried_over_amount > 0)) continue;
      for (const sourceId of sourceIdsByTenant.get(newSplit.tenant_id) || []) {
        sourceIdToNewSplitId.set(sourceId, newSplit.id);
      }
    }
    if (sourceIdToNewSplitId.size === 0) return;

    await Promise.all(
      Array.from(sourceIdToNewSplitId.entries()).map(([sourceId, newSplitId]) =>
        supabase.from('bill_splits').update({ carried_forward_into_split_id: newSplitId }).eq('id', sourceId)
      )
    );
    setBillSplits((prev) =>
      prev.map((s) =>
        sourceIdToNewSplitId.has(s.id) ? { ...s, carried_forward_into_split_id: sourceIdToNewSplitId.get(s.id) } : s
      )
    );
  };

  // tenantList override exists for callers (like loadSampleProperty) that
  // create tenants and immediately bill them in the same function — the
  // context's `tenants` closure won't include those until the next render.
  // CHR-24: description is required when billType === 'other'
  const createBillWithSplits = async ({ propertyId, billType, totalAmount, periodStart, periodEnd, dueDate, description = null, tenantList = tenants }) => {
    await requireEntitlement('max_bills_per_month');
    const propertyTenants = tenantList.filter((t) => t.property_id === propertyId && t.status !== 'former');
    if (propertyTenants.length === 0) {
      throw new Error('This property has no active tenants to split the bill across.');
    }

    // Round C: internet bills use flat per-person splitting (the service is
    // provisioned for the whole period regardless of when tenants moved in);
    // all other utility types use occupancy-day-weighted splitting.
    const splits = usesFlatSplit(billType)
      ? computeFlatSplitByHeadcount(propertyTenants, periodStart, periodEnd, totalAmount)
      : computeSplits(propertyTenants, periodStart, periodEnd, totalAmount);
    if (splits.length === 0) {
      throw new Error('No tenant occupancy overlaps this billing period.');
    }

    const { data: bill, error: billError } = await supabase
      .from('bills')
      .insert({
        property_id: propertyId,
        bill_type: billType,
        total_amount: totalAmount,
        billing_period_start: periodStart,
        billing_period_end: periodEnd,
        due_date: dueDate || null,
        // CHR-24: only persist description for 'other' type; null it out for all others
        description: billType === 'other' ? (description || null) : null,
        landlord_id: user.id,
      })
      .select()
      .single();
    if (billError) throw billError;

    // Snapshot source ids per tenant before this bill's splits exist, so the
    // carry-forward tagging below can't accidentally match its own new rows.
    const sourceIdsByTenant = new Map(propertyTenants.map((t) => [t.id, sourceSplitIdsForTenant(t.id)]));
    const splitsToInsert = splits.map((s) => {
      const remainder = unresolvedRemainderForTenant(s.tenant_id);
      return {
        ...s,
        bill_id: bill.id,
        landlord_id: user.id,
        owed_amount: s.owed_amount + remainder,
        carried_over_amount: remainder,
      };
    });

    const { data: insertedSplits, error: splitsError } = await supabase
      .from('bill_splits')
      .insert(splitsToInsert)
      .select();
    if (splitsError) throw splitsError;

    await tagCarriedForwardSources(insertedSplits, sourceIdsByTenant);

    setBills((prev) => [bill, ...prev]);
    setBillSplits((prev) => [...prev, ...insertedSplits]);
    // Audit: bill created (utility / water / electricity / internet / other)
    await writeBillEvent(bill.id, 'issued', {
      bill_type: billType,
      total_amount: totalAmount,
      period_start: periodStart,
      period_end: periodEnd,
      split_count: insertedSplits.length,
    });
    return { bill, splits: insertedSplits };
  };

  // Shared by recalculateBill, updateBill, and the roster-change auto-recalc:
  // recompute a bill's splits against its current field values and the
  // current active tenant list, updating matching tenant rows in place
  // (keeps id/access_token/status) and only inserting/deleting for tenants
  // that actually changed. tenantList defaults to context state, but callers
  // reacting to a just-applied tenant change pass the updated array directly
  // — setTenants() doesn't land in this closure's `tenants` until next render.
  const applyRecomputedSplits = async (bill, tenantList = tenants, exceptionsList = billSplitExceptions) => {
    const existingSplits = billSplits.filter((s) => s.bill_id === bill.id);
    const propertyTenants = tenantList.filter((t) => t.property_id === bill.property_id && t.status !== 'former');
    // CHR-21: negotiated absence exceptions only apply to occupancy-day
    // splitting — a flat per-person (internet) bill ignores occupancy days
    // entirely, so exceptions have no meaning there and are never passed in.
    // exceptionsList defaults to context state, but addOccupancyException/
    // removeOccupancyException pass the just-updated array directly — same
    // reason tenantList is overridable above: setBillSplitExceptions()
    // doesn't land in this closure's `billSplitExceptions` until next render.
    const exceptions = exceptionsList.filter((e) => e.bill_id === bill.id);
    // Round C: use the same split strategy as createBillWithSplits — internet
    // bills are flat-per-person, everything else is occupancy-day-weighted.
    const newSplits = usesFlatSplit(bill.bill_type)
      ? computeFlatSplitByHeadcount(
          propertyTenants,
          bill.billing_period_start,
          bill.billing_period_end,
          bill.total_amount
        )
      : computeSplits(
          propertyTenants,
          bill.billing_period_start,
          bill.billing_period_end,
          bill.total_amount,
          exceptions
        );

    const existingByTenantId = new Map(existingSplits.map((s) => [s.tenant_id, s]));
    const newTenantIds = new Set(newSplits.map((s) => s.tenant_id));

    const toUpdate = newSplits.filter((s) => existingByTenantId.has(s.tenant_id));
    const toInsert = newSplits
      .filter((s) => !existingByTenantId.has(s.tenant_id))
      .map((s) => ({ ...s, bill_id: bill.id, landlord_id: user.id }));
    const toDeleteIds = existingSplits
      .filter((s) => !newTenantIds.has(s.tenant_id))
      .map((s) => s.id);

    const updatedRows = await Promise.all(
      toUpdate.map(async (s) => {
        const existing = existingByTenantId.get(s.tenant_id);
        const { tenant_id, ...fields } = s;
        // Preserve any carry-forward this split already absorbed — computeSplits
        // only knows this bill's own base amount, so re-add the existing
        // carried_over_amount on top rather than silently stripping it on a
        // pre-send roster-change recompute.
        const carriedOver = Number(existing.carried_over_amount || 0);
        if (carriedOver > 0) fields.owed_amount = Number(fields.owed_amount) + carriedOver;
        const { data, error } = await supabase
          .from('bill_splits')
          .update(fields)
          .eq('id', existing.id)
          .select()
          .single();
        if (error) throw error;
        return data;
      })
    );

    let insertedRows = [];
    if (toInsert.length > 0) {
      const { data, error: insertError } = await supabase.from('bill_splits').insert(toInsert).select();
      if (insertError) throw insertError;
      insertedRows = data;
    }

    if (toDeleteIds.length > 0) {
      const { error: deleteError } = await supabase.from('bill_splits').delete().in('id', toDeleteIds);
      if (deleteError) throw deleteError;
    }

    const newBillSplitRows = [...updatedRows, ...insertedRows];
    setBillSplits((prev) => [...prev.filter((s) => s.bill_id !== bill.id), ...newBillSplitRows]);
    return newBillSplitRows;
  };

  // Called after any tenant roster change (add/edit/archive/delete). A
  // utility bill that's still an unsent draft (locked_at null) recomputes
  // live — this is what fixes "added tenant 2, bill still shows 100% for
  // tenant 1". A locked (already-sent) bill never auto-recomputes; instead
  // it's flagged needs_reissue so the landlord sees a banner and reissues
  // explicitly. A bill with any paid split is never touched either way.
  // Rent bills aren't in scope — rent has no shared-split roster to react to.
  const recalcUnlockedBillsForProperty = async (propertyId, tenantList = tenants) => {
    const propertyBills = bills.filter((b) => b.property_id === propertyId && b.bill_type !== 'rent');
    for (const bill of propertyBills) {
      const splits = billSplits.filter((s) => s.bill_id === bill.id);
      if (splits.some((s) => s.status === 'paid')) continue;

      if (bill.locked_at) {
        if (!bill.needs_reissue) {
          const { data, error } = await supabase
            .from('bills')
            .update({ needs_reissue: true })
            .eq('id', bill.id)
            .select()
            .single();
          if (!error) setBills((prev) => prev.map((b) => (b.id === bill.id ? data : b)));
        }
      } else {
        await applyRecomputedSplits(bill, tenantList);
      }
    }
  };

  // Explicit landlord action once a locked bill's roster has drifted
  // (needs_reissue) — recomputes against the current roster and clears the
  // flag. Same paid-split guard as recalculateBill/updateBill.
  const reissueBill = async (billId) => {
    const bill = bills.find((b) => b.id === billId);
    if (!bill) throw new Error('Bill not found');
    const existingSplits = billSplits.filter((s) => s.bill_id === billId);
    if (existingSplits.some((s) => s.status === 'paid')) {
      throw new Error('This bill has a payment already confirmed — it can no longer be reissued.');
    }
    await applyRecomputedSplits(bill);
    const { data, error } = await supabase
      .from('bills')
      .update({ needs_reissue: false })
      .eq('id', billId)
      .select()
      .single();
    if (error) throw error;
    setBills((prev) => prev.map((b) => (b.id === billId ? data : b)));
    // Audit: bill reissued after roster change
    await writeBillEvent(billId, 'reissued', { triggered_by: 'landlord_manual' });
    return data;
  };

  // Explicit, landlord-triggered recompute — never automatic. Refuses to
  // touch a bill once any tenant has confirmed paying it, since that would
  // silently rewrite a settled amount (the exact bug the v1 audit caught).
  const recalculateBill = async (billId) => {
    const bill = bills.find((b) => b.id === billId);
    if (!bill) throw new Error('Bill not found');

    const existingSplits = billSplits.filter((s) => s.bill_id === billId);
    if (existingSplits.some((s) => s.status === 'paid')) {
      throw new Error('This bill has a payment already confirmed — it can no longer be recalculated.');
    }

    return applyRecomputedSplits(bill);
  };

  // CHR-21/CHR-37: record a negotiated absence adjustment for a tenant on a
  // bill, then immediately recompute that bill's splits so the effect is
  // visible right away — same paid-split and lock guards as
  // recalculateBill/reissueBill, since this is a variant of "recompute the
  // split." The DB trigger (bill_split_exceptions_block_after_lock) enforces
  // the lock guard server-side too, but checking here first gives a clean
  // error message instead of a raw Postgres exception.
  const addOccupancyException = async ({ billId, tenantId, exceptionStart, exceptionEnd, reason = null }) => {
    const bill = bills.find((b) => b.id === billId);
    if (!bill) throw new Error('Bill not found');
    if (usesFlatSplit(bill.bill_type)) {
      throw new Error('Occupancy exceptions don’t apply to flat per-person bills like internet.');
    }
    if (bill.locked_at) {
      throw new Error('This bill has already been sent — reissue it before adding an exception.');
    }
    const existingSplits = billSplits.filter((s) => s.bill_id === billId);
    if (existingSplits.some((s) => s.status === 'paid')) {
      throw new Error('This bill has a payment already confirmed — it can no longer be adjusted.');
    }

    const { data, error } = await supabase
      .from('bill_split_exceptions')
      .insert({
        bill_id: billId,
        tenant_id: tenantId,
        exception_start: exceptionStart,
        exception_end: exceptionEnd,
        reason,
        landlord_id: user.id,
      })
      .select()
      .single();
    if (error) throw error;

    const updatedExceptions = [...billSplitExceptions, data];
    setBillSplitExceptions(updatedExceptions);
    await applyRecomputedSplits(bill, tenants, updatedExceptions);
    return data;
  };

  // Removes an exception (landlord corrected a mistake before sending) and
  // recomputes the bill back to what it would be without it.
  const removeOccupancyException = async (exceptionId) => {
    const exception = billSplitExceptions.find((e) => e.id === exceptionId);
    if (!exception) throw new Error('Exception not found');
    const bill = bills.find((b) => b.id === exception.bill_id);
    if (bill?.locked_at) {
      throw new Error('This bill has already been sent — reissue it before removing an exception.');
    }

    const { error } = await supabase.from('bill_split_exceptions').delete().eq('id', exceptionId);
    if (error) throw error;

    const updatedExceptions = billSplitExceptions.filter((e) => e.id !== exceptionId);
    setBillSplitExceptions(updatedExceptions);
    if (bill) await applyRecomputedSplits(bill, tenants, updatedExceptions);
  };

  // Corrects a bill's own fields (fat-fingered amount, wrong dates, etc.)
  // and recomputes its splits to match. Same paid-split guard as
  // recalculateBill — a settled bill's numbers can't move under a tenant.
  // CHR-24: description is required when billType === 'other'
  const updateBill = async ({ billId, billType, totalAmount, periodStart, periodEnd, dueDate, description = null }) => {
    const existingSplits = billSplits.filter((s) => s.bill_id === billId);
    if (existingSplits.some((s) => s.status === 'paid')) {
      throw new Error('This bill has a payment already confirmed — it can no longer be edited.');
    }

    const { data: updatedBill, error } = await supabase
      .from('bills')
      .update({
        bill_type: billType,
        total_amount: totalAmount,
        billing_period_start: periodStart,
        billing_period_end: periodEnd,
        due_date: dueDate || null,
        // CHR-24: only persist description for 'other' type; null it out for all others
        description: billType === 'other' ? (description || null) : null,
      })
      .eq('id', billId)
      .select()
      .single();
    if (error) throw error;
    setBills((prev) => prev.map((b) => (b.id === billId ? updatedBill : b)));

    await applyRecomputedSplits(updatedBill);
    return updatedBill;
  };

  // due_date doesn't affect split amounts, so it stays editable even once a
  // split has been paid — unlike updateBill above, which guards every field
  // to protect the number a tenant may already be looking at. Most rent
  // bills are auto-generated with due_date: null (see
  // generateDueRentBillsInner), so this is the only way to add one later.
  const updateBillDueDate = async (billId, dueDate) => {
    const { data: updatedBill, error } = await supabase
      .from('bills')
      .update({ due_date: dueDate || null })
      .eq('id', billId)
      .select()
      .single();
    if (error) throw error;
    setBills((prev) => prev.map((b) => (b.id === billId ? updatedBill : b)));
    return updatedBill;
  };

  // A rate is blocked from edit/delete only when it has actually been used
  // to compute a paid bill split — checked precisely via rate_breakdown[].rateId
  // on the split itself, not by date-range overlap with any paid bill.
  // This is the tighter guard from Round B: the old date-range check blocked
  // same-day corrections even when the rate had never been used by any bill,
  // because a different rate's paid bill happened to overlap the same date range.
  const rateHasBeenUsedInPaidSplit = (rateId, tenantId) => {
    return billSplits.some((s) => {
      if (s.tenant_id !== tenantId || s.status !== 'paid') return false;
      const breakdown = s.rate_breakdown;
      if (!Array.isArray(breakdown)) return false;
      return breakdown.some((seg) => seg.rateId === rateId);
    });
  };

  const rentRateEditGuard = (tenantId, rateId) => {
    return rateHasBeenUsedInPaidSplit(rateId, tenantId);
  };

  const addRentRate = async (tenantId, { amountCents, frequency, effectiveFrom }) => {
    const tenant = tenants.find((t) => t.id === tenantId);
    if (!tenant) throw new Error('Tenant not found');
    if (effectiveFrom < tenant.move_in_date) {
      throw new Error("Rate can't start before the tenant's move-in date.");
    }

    const tenantRates = rentRates.filter((r) => r.tenant_id === tenantId);

    // Same-day rate correction (Round B): when the open rate starts on the
    // exact same day as the requested effectiveFrom, and that rate has never
    // been used by any bill split, overwrite it in place (amount + frequency
    // only) rather than inserting a new row. This is the fix for the
    // "dead-end" bug: previously a same-day correction would either collide
    // with itself (overlap error) or be blocked by the blunt date-range guard.
    const openRate = tenantRates.find((r) => !r.effective_to);
    if (openRate && openRate.effective_from === effectiveFrom) {
      if (rateHasBeenUsedInPaidSplit(openRate.id, tenantId)) {
        throw new Error(
          'This rate has already been used in a paid bill and cannot be changed. Add a new rate starting from a later date instead.'
        );
      }
      // Safe to overwrite in place — same start date, never billed.
      const { data: updatedRate, error: updateError } = await supabase
        .from('rent_rates')
        .update({ amount_cents: amountCents, frequency })
        .eq('id', openRate.id)
        .select()
        .single();
      if (updateError) throw updateError;
      setRentRates((prev) => prev.map((r) => (r.id === openRate.id ? updatedRate : r)));
      await regenerateUnpaidRentBillsForTenant(tenantId);
      return updatedRate;
    }

    // Auto-close the previous open-ended rate the day before this one
    // starts, so consecutive rates never have a gap between them. This
    // rate is expected to "overlap" the new one before it's closed, so
    // it's excluded from the overlap check below rather than treated as
    // a conflict.
    const willAutoClose = openRate && openRate.effective_from < effectiveFrom;
    const ratesForOverlapCheck = willAutoClose
      ? tenantRates.filter((r) => r.id !== openRate.id)
      : tenantRates;

    if (ratesOverlap(ratesForOverlapCheck, effectiveFrom, null)) {
      const conflict = findOverlappingRate(ratesForOverlapCheck, effectiveFrom, null);
      const conflictRange = conflict
        ? `${conflict.effective_from} to ${conflict.effective_to || 'ongoing'}`
        : 'an existing rate';
      throw new Error(
        `This overlaps the existing rate from ${conflictRange}. Delete or adjust that rate below, then try again.`
      );
    }

    if (willAutoClose) {
      const dayBefore = new Date(effectiveFrom);
      dayBefore.setDate(dayBefore.getDate() - 1);
      const closedDate = dayBefore.toISOString().slice(0, 10);
      const { data: closedRate, error: closeError } = await supabase
        .from('rent_rates')
        .update({ effective_to: closedDate })
        .eq('id', openRate.id)
        .select()
        .single();
      if (closeError) throw closeError;
      setRentRates((prev) => prev.map((r) => (r.id === openRate.id ? closedRate : r)));
    }

    const { data, error } = await supabase
      .from('rent_rates')
      .insert({
        tenant_id: tenantId,
        landlord_id: user.id,
        amount_cents: amountCents,
        frequency,
        effective_from: effectiveFrom,
      })
      .select()
      .single();
    if (error) throw error;
    setRentRates((prev) => [...prev, data]);
    await regenerateUnpaidRentBillsForTenant(tenantId);
    return data;
  };

  const deleteRentRate = async (rateId) => {
    const rate = rentRates.find((r) => r.id === rateId);
    if (!rate) throw new Error('Rate not found');
    if (rentRateEditGuard(rate.tenant_id, rateId)) {
      throw new Error(
        'This rate was used for an already-paid rent bill and cannot be deleted. End-date it with a new rate instead.'
      );
    }
    const { error } = await supabase.from('rent_rates').delete().eq('id', rateId);
    if (error) throw error;
    setRentRates((prev) => prev.filter((r) => r.id !== rateId));
  };

  // 2026-08-17 (Chris's call): a rate change — amount or frequency, either
  // one changes what's owed — shouldn't wait for the next login/refresh
  // cycle to take effect. This regenerates the tenant's not-yet-paid rent
  // bills right away, so a frequency change agreed with a tenant mid-
  // conversation is reflected immediately.
  //
  // Only ever touches a bill_split with amount_paid = 0 — anything with
  // real money already recorded against it (paid or partial) is left
  // completely alone, same as the "never modify a sent bill's split"
  // guardrail everywhere else in this app. A shared bill that still has
  // other (monthly-cadence) tenants on it has only this tenant's own split
  // removed and the bill's total adjusted; a bill that was only ever this
  // tenant's is deleted outright. Regeneration then runs the same
  // per-tenant weekly/fortnightly generation logic as the normal login-
  // time sweep, resuming from whatever coverage remains — so there's no
  // overlap and no gap, exactly like the sweep's own cutover guarantee.
  const regenerateUnpaidRentBillsForTenant = async (tenantId) => {
    const tenant = tenants.find((t) => t.id === tenantId);
    const property = properties.find((p) => p.id === tenant?.property_id);
    if (!tenant || !property) return;

    const { data: unpaidSplits, error: fetchError } = await supabase
      .from('bill_splits')
      .select('id, owed_amount, bill_id, bills!inner(id, bill_type, total_amount)')
      .eq('tenant_id', tenantId)
      .eq('bills.bill_type', 'rent')
      .neq('status', 'paid')
      .eq('amount_paid', 0);
    if (fetchError) throw fetchError;

    for (const split of unpaidSplits || []) {
      const bill = split.bills;
      const { count } = await supabase
        .from('bill_splits')
        .select('id', { count: 'exact', head: true })
        .eq('bill_id', bill.id);
      if ((count ?? 0) <= 1) {
        await deleteBill(bill.id);
      } else {
        const { error: splitDeleteError } = await supabase.from('bill_splits').delete().eq('id', split.id);
        if (splitDeleteError) throw splitDeleteError;
        await supabase
          .from('bills')
          .update({ total_amount: Number(bill.total_amount) - Number(split.owed_amount) })
          .eq('id', bill.id);
        setBillSplits((prev) => prev.filter((s) => s.id !== split.id));
      }
    }

    const rates = rentRates.filter(r => r.tenant_id === tenantId);
    if (!rates.some(r => r.frequency !== 'monthly')) {
      await refresh();
      return;
    }

    // Fresh, tenant-scoped read of remaining rent coverage (after the
    // deletes above) to find where generation should resume from.
    const { data: remainingSplits, error: remainingError } = await supabase
      .from('bill_splits')
      .select('bills!inner(bill_type, billing_period_end)')
      .eq('tenant_id', tenantId);
    if (remainingError) throw remainingError;
    const existingEnds = (remainingSplits || [])
      .filter((s) => s.bills.bill_type === 'rent')
      .map((s) => s.bills.billing_period_end);

    const todayStr = todayLocal();
    const resumeFrom = nextPerTenantRentStartDate(tenant.move_in_date, existingEnds);
    if (resumeFrom > todayStr) {
      await refresh();
      return;
    }

    const periods = buildDatedPeriods(resumeFrom, todayStr, rates, tenant.move_out_date);
    for (const period of periods) {
      const charges = buildRentCharges([tenant], rentRates, period.start, period.end);
      if (charges.length === 0) continue;
      try {
        const inserted = await insertRentBillRow(property.id, period.start, period.end, period.end, charges, tenant.id);
        const periodContainsToday = period.start <= todayStr && todayStr <= period.end;
        if (periodContainsToday && tenant.email && landlordSettings?.notify_rent !== false) {
          for (const s of inserted.splits) {
            try {
              await sendBillEmail(s.id);
            } catch (err) {
              console.error('Failed to auto-send regenerated rent bill email:', err);
            }
          }
        }
      } catch (err) {
        if (err.code !== '23505') {
          console.error('Failed to regenerate per-tenant rent bill:', err);
        }
      }
    }
    await refresh();
  };

  // Rent works differently from a shared utility bill: each tenant is
  // charged their own rate (resolved day-by-day, prorated across any
  // mid-period rate change) rather than a portion of one shared total.
  // The "total" is just the sum of everyone's own charge.
  //
  // A rate's own effective_to window isn't enough on its own — a tenant who
  // moves out without their rate being explicitly end-dated would otherwise
  // keep being charged forever. Every rent computation clamps the period to
  // the tenant's move_out_date as well as the rate's own window.
  //
  // Symmetrically, clamp the start to move_in_date rather than trusting a
  // rate's effective_from alone: addRentRate blocks a *new* rate from
  // starting before move-in, but editing a tenant's move_in_date afterward
  // doesn't retroactively touch already-existing rates, so without this
  // clamp a corrected move-in date can leave stale rate coverage that bills
  // for days before the tenant actually lived there.
  const buildRentCharges = (propertyTenants, rentRatesList, periodStart, periodEnd) => {
    return propertyTenants
      .map((tenant) => {
        const tenantRates = rentRatesList.filter((r) => r.tenant_id === tenant.id);
        const clampedStart =
          tenant.move_in_date && tenant.move_in_date > periodStart ? tenant.move_in_date : periodStart;
        const clampedEnd =
          tenant.move_out_date && tenant.move_out_date < periodEnd ? tenant.move_out_date : periodEnd;
        if (clampedEnd < clampedStart) return { tenant, totalCents: 0, segments: [] };
        const { totalCents, segments } = computeRentForPeriod(tenantRates, clampedStart, clampedEnd);
        return { tenant, totalCents, segments };
      })
      .filter((c) => c.totalCents > 0);
  };

  const insertRentBillRow = async (propertyId, periodStart, periodEnd, dueDate, charges, tenantId = null) => {
    const totalCents = charges.reduce((sum, c) => sum + c.totalCents, 0);

    const { data: bill, error: billError } = await supabase
      .from('bills')
      .insert({
        property_id: propertyId,
        bill_type: 'rent',
        tenant_id: tenantId,
        total_amount: totalCents / 100,
        billing_period_start: periodStart,
        billing_period_end: periodEnd,
        due_date: dueDate || null,
        landlord_id: user.id,
      })
      .select()
      .single();
    if (billError) throw billError;

    // Round 2's carry-forward is scoped to utility<->utility only (see
    // unresolvedRemainderForTenant) — a rent bill never absorbs or
    // contributes a carried-forward remainder, so rent and utility arrears
    // never get conflated into one number on either kind of bill.
    const splitsToInsert = charges.map(({ tenant, totalCents: tenantCents, segments }) => ({
      bill_id: bill.id,
      tenant_id: tenant.id,
      tenant_name: tenant.name,
      room: tenant.room,
      number_of_occupants: tenant.number_of_occupants || 1,
      occupancy_days: segments.reduce((s, seg) => s + seg.days, 0),
      person_days: segments.reduce((s, seg) => s + seg.days, 0),
      percentage: Math.round((tenantCents / totalCents) * 10000) / 100,
      owed_amount: tenantCents / 100,
      occupancy_start: periodStart,
      occupancy_end: periodEnd,
      landlord_id: user.id,
      rate_breakdown: segments,
    }));

    const { data: insertedSplits, error: splitsError } = await supabase
      .from('bill_splits')
      .insert(splitsToInsert)
      .select();
    if (splitsError) throw splitsError;

    setBills((prev) => [bill, ...prev]);
    setBillSplits((prev) => [...prev, ...insertedSplits]);
    // Audit: rent bill issued
    await writeBillEvent(bill.id, 'issued', {
      bill_type: 'rent',
      total_cents: totalCents,
      period_start: periodStart,
      period_end: periodEnd,
      split_count: insertedSplits.length,
    });
    return { bill, splits: insertedSplits };
  };

  // Manual, landlord-triggered generation for an arbitrary period — kept
  // alongside the automatic monthly generation below for backfilling history
  // or an out-of-cycle charge.
  const createRentBill = async ({ propertyId, periodStart, periodEnd, dueDate }) => {
    await requireEntitlement('max_bills_per_month');
    const propertyTenants = tenants.filter((t) => t.property_id === propertyId && t.status !== 'former');
    const charges = buildRentCharges(propertyTenants, rentRates, periodStart, periodEnd);
    if (charges.length === 0) {
      throw new Error('No tenant has a rent rate covering this period.');
    }
    return insertRentBillRow(propertyId, periodStart, periodEnd, dueDate, charges);
  };

  // Guards against React StrictMode's dev-mode double-invoke of the mount
  // effect (both calls would otherwise see "no bill for this period yet" and
  // both insert) — a fast-path skip for the common case. The database's
  // bills_unique_rent_period index is the real safety net (covers e.g. two
  // browser tabs racing in production, which this ref can't see).
  const rentGenerationInFlight = useRef(false);

  // Runs once per login (from refresh, with freshly-fetched data rather than
  // this closure's state — see the comment in refresh()). For each property,
  // auto-generates any missing calendar-month rent bill from the earliest
  // rent-rate effective_from date for that property's active tenants up to
  // the current month. The lookback is capped at 12 months to align with the
  // Australian financial year cycle and prevent runaway backfills on accounts
  // that enter old rate data.
  //
  // "Silent history" rule: auto-email is only sent for the current calendar
  // month. Historical backfill periods are generated silently (status stays
  // pending, no email) — a landlord onboarding mid-year should not spam
  // tenants with emails for rent they already paid months ago.
  //
  // Stops charging a tenant from their move-out date via buildRentCharges;
  // picks up a new rate automatically since it just reads whatever rate is in
  // force for each day. Silently skips a property/period with nothing
  // billable (no active tenant has a rate covering it yet).
  const generateDueRentBills = async ({
    properties: propsList,
    tenants: tenantsList,
    bills: billsList,
    billSplits: billSplitsList,
    rentRates: ratesList,
    settings,
  }) => {
    if (rentGenerationInFlight.current) return;
    rentGenerationInFlight.current = true;
    try {
      await generateDueRentBillsInner({ propsList, tenantsList, billsList, billSplitsList, ratesList, settings });
    } finally {
      rentGenerationInFlight.current = false;
    }
  };

  const generateDueRentBillsInner = async ({ propsList, tenantsList, billsList, billSplitsList, ratesList, settings }) => {
    const now = new Date();
    const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const currentMonthStartStr = formatLocalDate(currentMonthStart);
    const todayStr = formatLocalDate(now);

    // Auto-email a just-generated split, but only if its bill's period
    // actually contains today — shared with both generation paths below so
    // the "silent history, live email for the current bill" rule behaves
    // identically for monthly and per-tenant cadences.
    const maybeAutoEmail = async (inserted, periodContainsToday, tenantsForLookup) => {
      if (!periodContainsToday || settings?.notify_rent === false) return;
      for (const split of inserted.splits) {
        const tenant = tenantsForLookup.find((t) => t.id === split.tenant_id);
        if (!tenant?.email) continue;
        try {
          await sendBillEmail(split.id);
        } catch (err) {
          console.error('Failed to auto-send rent bill email:', err);
        }
      }
    };

    for (const property of propsList) {
      const propertyTenants = tenantsList.filter((t) => t.property_id === property.id && t.status !== 'former');
      if (propertyTenants.length === 0) continue;

      // Keep tenants with stepped history on their own timeline, even
      // when their next rate is monthly. Never rebill a shared period.
      const existingBills = billsList;
      const perTenantCadenceTenants = propertyTenants.filter(t =>
        ratesList.some(r => r.tenant_id === t.id && r.frequency !== 'monthly') ||
        existingBills.some(b => b.tenant_id === t.id && b.bill_type === 'rent'));
      const monthlyTenants = propertyTenants.filter((t) => !perTenantCadenceTenants.includes(t));

      // ── Shared monthly path (unchanged behaviour for monthly tenants) ──
      if (monthlyTenants.length > 0) {
        const startMonth = earliestGenerationMonthForProperty(monthlyTenants, ratesList);
        const periods = buildGenerationPeriods(startMonth, currentMonthStart);

        for (const period of periods) {
          const alreadyExists = billsList.some(
            (b) =>
              b.property_id === property.id &&
              b.bill_type === 'rent' &&
              b.tenant_id == null &&
              b.billing_period_start === period.start &&
              b.billing_period_end === period.end
          );
          if (alreadyExists) continue;

          const charges = buildRentCharges(monthlyTenants, ratesList, period.start, period.end);
          if (charges.length === 0) continue;

          // A rent bill needs a real due_date, not null — otherwise it can
          // never be flagged overdue or trigger a reminder (effectiveStatus
          // in src/lib/paymentStatus.js can't derive "overdue" without one).
          // Defaulting to the period's own end date is the safest choice:
          // it's always a real, already-known date, and a landlord can
          // still edit it per-bill.
          let inserted;
          try {
            inserted = await insertRentBillRow(property.id, period.start, period.end, period.end, charges);
          } catch (err) {
            if (err.code === '23505') {
              // Another concurrent run (StrictMode's double-invoke, or a
              // second tab) already created this exact period's bill — the
              // database's bills_unique_rent_period index is the real
              // guard here, this is the expected, benign outcome of
              // losing the race.
            } else {
              console.error('Failed to auto-generate rent bill:', err);
            }
            continue;
          }
          // Reflect this period's bill in the list we're iterating so a
          // later loop iteration doesn't re-check against stale data.
          billsList = [...billsList, inserted.bill];

          // Silent-history rule: only auto-email for the current calendar
          // month. Historical backfill periods are generated silently so
          // a landlord onboarding mid-year doesn't spam tenants with
          // emails for rent that was already paid months ago.
          await maybeAutoEmail(inserted, period.start === currentMonthStartStr, monthlyTenants);
        }
      }

      // ── Per-tenant weekly/fortnightly path ──
      for (const tenant of perTenantCadenceTenants) {
        const rates = ratesList.filter(r => r.tenant_id === tenant.id);

        // Resume from the day after the most recent bill that already
        // covers this tenant (shared or per-tenant) — guarantees no
        // overlap and no gap with bills generated before this tenant's
        // cadence became per-tenant (e.g. an existing shared monthly bill
        // that already covers days now nominally in a "fortnightly"
        // period). Purely forward-looking; nothing already generated is
        // ever touched.
        const existingEnds = billsList
          .filter((b) => b.bill_type === 'rent')
          .flatMap((b) => {
            // Shared bills: this tenant is covered if a split for them
            // exists on it. Per-tenant bills: covered if it's theirs.
            const coversTenant =
              b.tenant_id === tenant.id ||
              (b.tenant_id == null &&
                billSplitsList.some((s) => s.bill_id === b.id && s.tenant_id === tenant.id));
            return coversTenant ? [b.billing_period_end] : [];
          });
        const resumeFrom = nextPerTenantRentStartDate(tenant.move_in_date, existingEnds);
        if (resumeFrom > todayStr) continue; // nothing due yet

        const periods = buildDatedPeriods(resumeFrom, todayStr, rates, tenant.move_out_date);

        for (const period of periods) {
          const alreadyExists = billsList.some(
            (b) =>
              b.tenant_id === tenant.id &&
              b.bill_type === 'rent' &&
              b.billing_period_start === period.start &&
              b.billing_period_end === period.end
          );
          if (alreadyExists) continue;

          const charges = buildRentCharges([tenant], ratesList, period.start, period.end);
          if (charges.length === 0) continue;

          let inserted;
          try {
            inserted = await insertRentBillRow(
              property.id,
              period.start,
              period.end,
              period.end,
              charges,
              tenant.id
            );
          } catch (err) {
            if (err.code === '23505') {
              // Same benign concurrent-run race as the shared path, guarded
              // here by bills_unique_rent_period_per_tenant instead.
            } else {
              console.error('Failed to auto-generate per-tenant rent bill:', err);
            }
            continue;
          }
          billsList = [...billsList, inserted.bill];

          const periodContainsToday = period.start <= todayStr && todayStr <= period.end;
          await maybeAutoEmail(inserted, periodContainsToday, [tenant]);
        }
      }
    }
  };

  // The 60-second aha: a fully-formed property with two tenants (staggered
  // move-in dates, so the split visibly isn't 50/50) and one utility bill
  // already split — so a new landlord sees the breakdown card before typing
  // anything. Uses last month as the bill period so it's always plausible
  // regardless of when this runs.
  const loadSampleProperty = async () => {
    const now = new Date();
    const periodEndDate = new Date(now.getFullYear(), now.getMonth(), 0);
    const periodStartDate = new Date(periodEndDate.getFullYear(), periodEndDate.getMonth(), 1);
    const midDate = new Date(periodStartDate);
    midDate.setDate(15);
    const fmt = formatLocalDate;

    const property = await createProperty({
      name: 'Sample Share House',
      address: '12 Example Street, Melbourne',
      description: 'A sample property showing how Settleroo splits a bill fairly — delete any time.',
    });

    const alice = await createTenant({
      propertyId: property.id,
      name: 'Alice (sample)',
      email: '',
      phone: '',
      room: 'Room 1',
      moveInDate: fmt(periodStartDate),
      moveOutDate: '',
      numberOfOccupants: 1,
    });
    const bob = await createTenant({
      propertyId: property.id,
      name: 'Bob (sample)',
      email: '',
      phone: '',
      room: 'Room 2',
      moveInDate: fmt(midDate),
      moveOutDate: '',
      numberOfOccupants: 1,
    });

    await createBillWithSplits({
      propertyId: property.id,
      billType: 'electricity',
      totalAmount: 120,
      periodStart: fmt(periodStartDate),
      periodEnd: fmt(periodEndDate),
      dueDate: null,
      tenantList: [alice, bob],
    });

    return property;
  };

  // ─── bill_events helpers ────────────────────────────────────────────────
  // Fire-and-forget: we never block the primary action on an audit write
  // failure — a missing event row is always preferable to a broken UI.
  const writeBillEvent = async (billId, eventType, payload = {}) => {
    try {
      await supabase.from('bill_events').insert({
        bill_id: billId,
        event_type: eventType,
        actor_type: 'landlord',
        actor_id: user?.id ?? null,
        payload,
      });
    } catch (err) {
      console.warn('[bill_events] failed to write event:', eventType, err);
    }
  };

  // Read-side counterpart, used by BillActivityTimeline — landlords already
  // have SELECT RLS on bill_events for their own bills (Phase B), so this is
  // a plain client-side query, no RPC needed. Fetched on demand per bill
  // rather than bulk-loaded into context state, since most bills' activity
  // is never actually viewed.
  const fetchBillEvents = async (billId) => {
    const { data, error } = await supabase
      .from('bill_events')
      .select('*')
      .eq('bill_id', billId)
      .order('created_at', { ascending: false });
    if (error) throw error;
    return data || [];
  };

  const deleteBill = async (billId) => {
    const bill = bills.find((b) => b.id === billId);
    if (bill?.attachment_path) {
      await supabase.storage.from('bill-attachments').remove([bill.attachment_path]);
    }
    const { error } = await supabase.from('bills').delete().eq('id', billId);
    if (error) throw error;
    setBills((prev) => prev.filter((b) => b.id !== billId));
    setBillSplits((prev) => prev.filter((s) => s.bill_id !== billId));
  };

  const setBillSplitStatus = async (splitId, status) => {
    const updates = { status };
    if (status === 'paid') updates.paid_at = new Date().toISOString();
    if (status === 'pending') {
      // Undoing a mark-paid/payment mistake should read as "no payment
      // recorded" rather than leaving a stale amount_paid behind.
      updates.paid_at = null;
      updates.viewed_at = null;
      updates.amount_paid = 0;
    }
    const { data, error } = await supabase
      .from('bill_splits')
      .update(updates)
      .eq('id', splitId)
      .select()
      .single();
    if (error) throw error;
    setBillSplits((prev) => prev.map((s) => (s.id === splitId ? data : s)));
    // Audit: landlord manually confirmed payment or undid it
    const split = data;
    if (split?.bill_id) {
      const eventType = status === 'paid' ? 'confirmed' : 'issued'; // 'issued' = reset to pending
      await writeBillEvent(split.bill_id, eventType, {
        split_id: splitId,
        tenant_id: split.tenant_id,
        action: status === 'paid' ? 'landlord_mark_paid' : 'landlord_undo_paid',
      });
    }
    return data;
  };

  // 2026-08-13: for a newly added tenant whose move-in date is in the past,
  // the auto-generation engine silently backfills rent bills for every month
  // since then (see generateDueRentBillsInner's "silent-history rule") —
  // Chris flagged that landing on a wall of pre-existing "overdue" bills for
  // rent that was actually already settled is confusing/misleading. Rather
  // than guess, the landlord is asked once at tenant-creation time; if they
  // confirm it's already settled, this bulk-marks every backfilled rent
  // split (bill period already ended, not already paid) — reusing
  // setBillSplitStatus per-row so the exact same paid_at/bill_events/local-
  // state update happens as a single manual Mark Paid click would.
  // Queries Supabase directly (not local billSplits state) since this runs
  // immediately after a refresh() that generated these bills server-side —
  // the local context arrays won't include them until a subsequent refresh.
  const markPastRentSettled = async (tenantId) => {
    const todayStr = todayLocal();
    const { data: rows, error } = await supabase
      .from('bill_splits')
      .select('id, bills!inner(bill_type, billing_period_end)')
      .eq('tenant_id', tenantId)
      .eq('bills.bill_type', 'rent')
      .lte('bills.billing_period_end', todayStr)
      .neq('status', 'paid');
    if (error) throw error;
    for (const row of rows || []) {
      await setBillSplitStatus(row.id, 'paid');
    }
    return (rows || []).length;
  };

  // Round 2: landlord records what a tenant actually paid against a split —
  // full or partial. Auto-flips status to 'paid' once amount_paid covers
  // owed_amount; otherwise status is untouched and the UI derives "Partial"
  // itself, the same way effectiveStatus derives "Overdue".
  const recordPartialPayment = async (splitId, amountPaid) => {
    const split = billSplits.find((s) => s.id === splitId);
    const updates = { amount_paid: amountPaid };
    const isFullPayment = amountPaid >= Number(split?.owed_amount || 0);
    if (isFullPayment) {
      updates.status = 'paid';
      updates.paid_at = new Date().toISOString();
    }
    const { data, error } = await supabase
      .from('bill_splits')
      .update(updates)
      .eq('id', splitId)
      .select()
      .single();
    if (error) throw error;
    setBillSplits((prev) => prev.map((s) => (s.id === splitId ? data : s)));
    // Audit: partial or full payment recorded by landlord
    if (data?.bill_id) {
      await writeBillEvent(data.bill_id,
        isFullPayment ? 'confirmed' : 'partial_payment_recorded',
        {
          split_id: splitId,
          tenant_id: data.tenant_id,
          amount_paid: amountPaid,
          owed_amount: split?.owed_amount,
          is_full_payment: isFullPayment,
        }
      );
    }
    return data;
  };

  const sendBillEmail = async (splitId) => {
    const { data, error } = await supabase.functions.invoke('send-bill-email', {
      body: { splitId },
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    // The sender replaces expired links. Keep the copy-link action in sync.
    const { data: renewed } = await supabase.from('bill_splits')
      .select('access_token, expires_at').eq('id', splitId).maybeSingle();
    setBillSplits((prev) =>
      prev.map((s) => (s.id === splitId ? { ...s, ...renewed, email_sent_at: new Date().toISOString() } : s))
    );

    // First send locks a utility bill's split — from here, roster changes
    // flag needs_reissue instead of silently rewriting a number the tenant
    // may already be looking at.
    const split = billSplits.find((s) => s.id === splitId);
    const bill = split && bills.find((b) => b.id === split.bill_id);
    if (bill && bill.bill_type !== 'rent' && !bill.locked_at) {
      const { data: lockedBill, error: lockError } = await supabase
        .from('bills')
        .update({ locked_at: new Date().toISOString() })
        .eq('id', bill.id)
        .select()
        .single();
      if (!lockError) setBills((prev) => prev.map((b) => (b.id === bill.id ? lockedBill : b)));
    }
    // Audit: bill link sent to tenant
    if (bill?.id) {
      await writeBillEvent(bill.id, 'sent', {
        split_id: splitId,
        tenant_id: split?.tenant_id,
        tenant_email: split?.tenant_name,
      });
    }
    return data;
  };

  // Rotates a tenant's access_token so any previously shared link stops
  // working immediately — for a lost device, a mistaken recipient, etc.
  const revokeSplitToken = async (splitId) => {
    const { data: newToken, error } = await supabase.rpc('revoke_bill_split_token', { p_split_id: splitId });
    if (error) throw error;
    setBillSplits((prev) => prev.map((s) => (s.id === splitId ? { ...s, access_token: newToken, expires_at: new Date(Date.now() + 90 * 86400000).toISOString() } : s)));
    // Audit: tenant token rotated by landlord
    const split = billSplits.find((s) => s.id === splitId);
    if (split?.bill_id) {
      await writeBillEvent(split.bill_id, 'token_revoked', {
        split_id: splitId,
        tenant_id: split.tenant_id,
      });
    }
    return newToken;
  };

  const uploadBillAttachment = async (billId, file) => {
    const extension = file.name.split('.').pop();
    const path = `${billId}/${Date.now()}.${extension}`;

    const { error: uploadError } = await supabase.storage.from('bill-attachments').upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (uploadError) throw uploadError;

    const { data, error } = await supabase
      .from('bills')
      .update({ attachment_path: path, attachment_name: file.name, attachment_type: file.type })
      .eq('id', billId)
      .select()
      .single();
    if (error) throw error;

    setBills((prev) => prev.map((b) => (b.id === billId ? data : b)));
    return data;
  };

  const removeBillAttachment = async (billId) => {
    const bill = bills.find((b) => b.id === billId);
    if (bill?.attachment_path) {
      await supabase.storage.from('bill-attachments').remove([bill.attachment_path]);
    }
    const { data, error } = await supabase
      .from('bills')
      .update({ attachment_path: null, attachment_name: null, attachment_type: null })
      .eq('id', billId)
      .select()
      .single();
    if (error) throw error;
    setBills((prev) => prev.map((b) => (b.id === billId ? data : b)));
    return data;
  };

  // Bucket is private now (P0-6 fix), so the landlord gets a short-lived
  // signed URL via their own authenticated session (owner-scoped RLS).
  const getBillAttachmentSignedUrl = async (attachmentPath) => {
    if (!attachmentPath) return null;
    const { data, error } = await supabase.storage
      .from('bill-attachments')
      .createSignedUrl(attachmentPath, 3600);
    if (error) throw error;
    return data.signedUrl;
  };

  const value = {
    properties,
    tenants,
    bills,
    billSplits,
    billSplitExceptions,
    rentRates,
    landlordSettings,
    setNotifyOverdue,
    setNotifyRent,
    setArrearsAutopilot,
    loading,
    error,
    refresh,
    fetchBillEvents,
    setBillSplitStatus,
    markPastRentSettled,
    recordPartialPayment,
    sendBillEmail,
    revokeSplitToken,
    uploadBillAttachment,
    removeBillAttachment,
    getBillAttachmentSignedUrl,
    createProperty,
    updateProperty,
    deleteProperty,
    loadSampleProperty,
    createTenant,
    updateTenant,
    deleteTenant,
    reactivateTenant,
    createBillWithSplits,
    updateBill,
    updateBillDueDate,
    recalculateBill,
    reissueBill,
    addOccupancyException,
    removeOccupancyException,
    deleteBill,
    addRentRate,
    deleteRentRate,
    createRentBill,
    entitlementBlock,
    clearEntitlementBlock,
  };

  return (
    <PropertyContext.Provider value={value}>
      {children}
    </PropertyContext.Provider>
  );
};
