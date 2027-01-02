import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CalendarClock, CreditCard, ExternalLink, Inbox, Loader2, Wallet, Bell } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { useProperties } from '../contexts/PropertyContext';
import { effectiveStatus, isOutstanding, remainingCents, allocationWarnings } from '../lib/paymentStatus';
import { todayLocal } from '../lib/dates';
import Money from '../components/Money';
import OwedBreakdown from '../components/OwedBreakdown';
import StatusBadge from '../components/StatusBadge';
import SplitActions from '../components/SplitActions';
import NameSetupBanner from '../components/NameSetupBanner';

// "Inbox zero for property money" — a returning landlord sees what needs
// attention, not a marketing hero. Everything here is derived from data
// PropertyContext already loads account-wide; no new Supabase calls.
// Rows are atomic (one charge each) with inline actions — clicking Mark
// Paid or Send acts right here, it doesn't send you off to the property
// page just to do it.
const Dashboard = () => {
  const {
    properties,
    tenants,
    bills,
    billSplits,
    landlordSettings,
    setNotifyOverdue,
    setNotifyRent,
    setArrearsAutopilot,
    setBillSplitStatus,
    recordPartialPayment,
    sendBillEmail,
    revokeSplitToken,
    updateTenant,
    loading,
    error,
    refresh,
  } = useProperties();
  const [savingNotify, setSavingNotify] = useState(false);
  const [savingRentNotify, setSavingRentNotify] = useState(false);
  const [savingAutopilot, setSavingAutopilot] = useState(false);
  const [sendingSplitId, setSendingSplitId] = useState(null);
  const [actionError, setActionError] = useState('');
  const [filterPropertyId, setFilterPropertyId] = useState('all');
  const [filterType, setFilterType] = useState('all');
  const [balanceSearch, setBalanceSearch] = useState('');
  // 2026-08-13: bulk-select for the work queue — clearing a batch of overdue
  // rows one Mark Paid click at a time was the exact friction Chris flagged.
  const [selectedSplitIds, setSelectedSplitIds] = useState([]);
  const [bulkMarking, setBulkMarking] = useState(false);

  // CHR-34 Phase C: load subscription state to show 'Manage billing' for
  // Stripe-managed Pro accounts. Loaded here (not in PropertyContext) because
  // it's a dashboard-only concern and we don't want to add billing state to
  // the global context.
  const [stripeSubscription, setStripeSubscription] = useState(null);
  const [portalLoading, setPortalLoading] = useState(false);

  useEffect(() => {
    supabase
      .from('subscriptions')
      .select('plan_id, source, status')
      .single()
      .then(({ data }) => {
        if (data?.source === 'stripe' && data?.status === 'active' && data?.plan_id === 'pro') {
          setStripeSubscription(data);
        }
      });
  }, []);

  const handleManageBilling = async () => {
    setPortalLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const supabaseUrl = process.env.REACT_APP_SUPABASE_URL;
      const anonKey = process.env.REACT_APP_SUPABASE_ANON_KEY;
      const res = await fetch(`${supabaseUrl}/functions/v1/create-portal-session`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
          apikey: anonKey,
        },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Portal error');
      window.location.href = json.url;
    } catch (err) {
      setActionError(err.message || 'Could not open billing portal');
      setPortalLoading(false);
    }
  };

  const handleToggleNotify = async () => {
    setSavingNotify(true);
    try {
      await setNotifyOverdue(!landlordSettings.notify_overdue);
    } catch (err) {
      console.error('Failed to update reminder setting:', err);
    } finally {
      setSavingNotify(false);
    }
  };

  const handleToggleRentNotify = async () => {
    setSavingRentNotify(true);
    try {
      await setNotifyRent(!landlordSettings.notify_rent);
    } catch (err) {
      console.error('Failed to update rent notification setting:', err);
    } finally {
      setSavingRentNotify(false);
    }
  };

  // CHR-41: one opt-in unlocks the whole friendly→firm→final escalation
  // sequence going forward — no per-stage confirm, matching the roadmap's
  // "autopilot" framing and Chris's explicit approval-model call.
  const handleToggleAutopilot = async () => {
    setSavingAutopilot(true);
    try {
      await setArrearsAutopilot(!landlordSettings.arrears_autopilot_enabled);
    } catch (err) {
      console.error('Failed to update arrears autopilot setting:', err);
    } finally {
      setSavingAutopilot(false);
    }
  };

  const handleRevokeLink = async (split) => {
    if (!window.confirm(`Revoke ${split.tenant_name}'s current bill link? The old link will stop working immediately.`)) return false;
    await revokeSplitToken(split.id);
    return true;
  };

  const handleSendEmail = async (split) => {
    const tenant = tenants.find((t) => t.id === split.tenant_id);
    if (!tenant?.email) {
      setActionError(`${split.tenant_name} has no email on file. Add one on their tenant record.`);
      return;
    }
    setActionError('');
    setSendingSplitId(split.id);
    try {
      await sendBillEmail(split.id);
    } catch (err) {
      console.error('Failed to send bill email:', err);
      setActionError(err.message || 'Failed to send email');
    } finally {
      setSendingSplitId(null);
    }
  };

  const toggleSelectSplit = (splitId) => {
    setSelectedSplitIds((prev) =>
      prev.includes(splitId) ? prev.filter((id) => id !== splitId) : [...prev, splitId]
    );
  };

  const handleBulkMarkPaid = async (rows) => {
    const ids = rows.filter(({ split }) => !split.payment_reported_at).map(({ split }) => split.id).filter((id) => selectedSplitIds.includes(id));
    if (ids.length === 0) return;
    if (!window.confirm(`Mark ${ids.length} bill${ids.length === 1 ? '' : 's'} as paid?`)) return;
    setBulkMarking(true);
    setActionError('');
    try {
      // Sequential, not Promise.all — mirrors the single-row mark-paid path
      // exactly (one at a time via the same setBillSplitStatus call), so a
      // partial failure part-way through a large batch doesn't leave the
      // context's local state and the DB in different shapes.
      for (const id of ids) {
        await setBillSplitStatus(id, 'paid');
      }
      setSelectedSplitIds([]);
    } catch (err) {
      console.error('Bulk mark-paid failed:', err);
      setActionError(err.message || 'Failed to mark some bills as paid');
    } finally {
      setBulkMarking(false);
    }
  };

  const propertyById = (propertyId) => properties.find((p) => p.id === propertyId);

  const warnings = allocationWarnings(bills, billSplits);
  const outstandingSplits = billSplits.filter(isOutstanding);
  const today = todayLocal();

  // 2026-08-17: lease end dates within the next 4 weeks — the same window
  // the landlord-reminder cron uses, surfaced here too so it's visible
  // without waiting for an email. fixed_term_end is deliberately distinct
  // from move_out_date: a lease can be extended (pushing this forward)
  // without the tenant ever having actually given notice.
  const FOUR_WEEKS_MS = 28 * 86400000;
  const leasesEndingSoon = tenants
    .filter((t) => t.status !== 'former' && t.fixed_term_end && t.fixed_term_end >= today)
    .filter((t) => new Date(t.fixed_term_end) - new Date(today) <= FOUR_WEEKS_MS)
    .map((t) => ({
      tenant: t,
      property: propertyById(t.property_id),
      daysRemaining: Math.round((new Date(t.fixed_term_end) - new Date(today)) / 86400000),
    }))
    .sort((a, b) => a.tenant.fixed_term_end.localeCompare(b.tenant.fixed_term_end));

  const handleConfirmMoveOut = async (tenant) => {
    if (
      !window.confirm(
        `Confirm ${tenant.name} is moving out on ${tenant.fixed_term_end} and not extending their lease?`
      )
    )
      return;
    try {
      await updateTenant(tenant.id, { move_out_date: tenant.fixed_term_end });
    } catch (err) {
      console.error('Failed to confirm move-out:', err);
      setActionError(err.message || 'Failed to confirm move-out');
    }
  };

  const billById = new Map(bills.map((b) => [b.id, b]));
  const outstandingWithBill = outstandingSplits
    .map((split) => ({ split, bill: billById.get(split.bill_id) }))
    .filter((row) => row.bill);

  const totalOutstandingCents = outstandingWithBill.reduce(
    (sum, { split }) => sum + remainingCents(split),
    0
  );
  const overdueCount = outstandingWithBill.filter(({ bill }) => bill.due_date && bill.due_date < today).length;
  // Keep the row alongside the date so the "Next due" tile can link
  // straight to that tenant instead of being a dead-end static figure.
  const nextDueRow = outstandingWithBill
    .filter(({ bill }) => bill.due_date && bill.due_date >= today)
    .sort((a, b) => a.bill.due_date.localeCompare(b.bill.due_date))[0];
  const nextDueDate = nextDueRow?.bill.due_date;

  const filteredWithBill = outstandingWithBill.filter(({ bill }) => {
    if (filterPropertyId !== 'all' && bill.property_id !== filterPropertyId) return false;
    if (filterType === 'rent' && bill.bill_type !== 'rent') return false;
    if (filterType === 'utility' && bill.bill_type === 'rent') return false;
    return true;
  });

  const workQueue = filteredWithBill
    .sort((a, b) => {
      const aOverdue = a.bill.due_date && a.bill.due_date < today;
      const bOverdue = b.bill.due_date && b.bill.due_date < today;
      if (aOverdue !== bOverdue) return aOverdue ? -1 : 1;
      return (a.bill.due_date || '9999-99-99').localeCompare(b.bill.due_date || '9999-99-99');
    })
    .slice(0, 30);

  // "Who owes me what in total" — grouped by tenant across every bill
  // (rent + utilities), not just the one in front of you. Follows the same
  // property/type filters as the queue below.
  //
  // CHR-46: no artificial cap (the old top-10 cutoff was invisible and
  // silent at 30+ tenants — see docs/2026-07-31-multi-property-arrears-
  // design-decision.md). Sorted by collection *severity*, not raw dollar
  // amount: severity = maxDaysOverdue × totalOwedCents, so "$50 overdue by
  // 60 days" ranks above "$500 not yet due" — urgency over size, per the
  // research's collection-first framing. maxDaysOverdue is the worst
  // overdue-days across that tenant's outstanding splits; 0 if nothing of
  // theirs is overdue, which naturally sorts non-overdue tenants to the
  // bottom (tie-broken by amount).
  const balanceByTenant = new Map();
  filteredWithBill.forEach(({ split, bill }) => {
    const key = split.tenant_id;
    const cents = remainingCents(split);
    const daysOverdue = bill.due_date && bill.due_date < today
      ? Math.round((new Date(today) - new Date(bill.due_date)) / 86400000)
      : 0;
    const existing = balanceByTenant.get(key);
    if (existing) {
      existing.cents += cents;
      existing.maxDaysOverdue = Math.max(existing.maxDaysOverdue, daysOverdue);
    } else {
      balanceByTenant.set(key, {
        tenantId: split.tenant_id,
        tenantName: split.tenant_name,
        propertyId: bill.property_id,
        propertyName: propertyById(bill.property_id)?.name,
        cents,
        maxDaysOverdue: daysOverdue,
      });
    }
  });
  const allTenantBalances = Array.from(balanceByTenant.values()).sort((a, b) => {
    const severityDiff = b.maxDaysOverdue * b.cents - a.maxDaysOverdue * a.cents;
    return severityDiff !== 0 ? severityDiff : b.cents - a.cents;
  });
  const balanceSearchTerm = balanceSearch.trim().toLowerCase();
  const tenantBalances = balanceSearchTerm
    ? allTenantBalances.filter(
        (row) =>
          row.tenantName.toLowerCase().includes(balanceSearchTerm) ||
          (row.propertyName || '').toLowerCase().includes(balanceSearchTerm)
      )
    : allTenantBalances;

  if (loading) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <p className="text-secondary-600">Loading your portfolio…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="card text-center py-12">
          <AlertCircle className="w-10 h-10 text-danger-600 mx-auto mb-3" />
          <p className="text-secondary-700 mb-4">Couldn't load your dashboard: {error}</p>
          <button onClick={refresh} className="btn-secondary">
            Try again
          </button>
        </div>
      </div>
    );
  }

  if (properties.length === 0) {
    return (
      <div className="live-wrap">
        <section className="live-start">
          <div>
            <p className="kicker">Getting started · Step 1 of 3</p>
            <h1>Set up your first property</h1>
            <p>Start with the address. Add the people who live there, then see how much each person owes.</p>
            <div className="flex flex-wrap gap-3">
              <Link to="/properties?new=1" className="btn-primary">Add a property</Link>
              <a href="/#/demo" className="btn-secondary">Try the demo</a>
            </div>
            <small>The demo uses fictional data. Nothing is sent or saved to your properties.</small>
          </div>
          <ol className="card">
            <li><strong>1</strong><div><b>Property</b><p>Enter an address and an optional short name.</p></div></li>
            <li><strong>2</strong><div><b>Tenants</b><p>Add rooms, move-in dates and occupancy.</p></div></li>
            <li><strong>3</strong><div><b>First bill</b><p>Check the period, current charges and each share.</p></div></li>
          </ol>
        </section>
      </div>
    );
  }

  return (
    <div className="live-wrap">
      <NameSetupBanner />
      <div className="live-title">
        <div><p className="kicker">Landlord dashboard</p><h1>Your portfolio</h1></div>
        <Link to="/properties?new=1" className="btn-primary">+ Add property</Link>
      </div>
      <details className="live-settings">
        <summary>Rent emails, reminders and billing</summary>
        <div className="flex flex-wrap gap-4 py-3">
          <button
            onClick={handleToggleRentNotify}
            disabled={savingRentNotify}
            className="flex items-center space-x-2 text-sm text-secondary-500 hover:text-secondary-900 disabled:opacity-50"
            title="Email tenants automatically when a new rent bill is generated"
          >
            <Bell className="w-4 h-4" />
            <span>Rent emails: {landlordSettings.notify_rent ? 'On' : 'Off'}</span>
          </button>
          <button
            onClick={handleToggleNotify}
            disabled={savingNotify}
            className="flex items-center space-x-2 text-sm text-secondary-500 hover:text-secondary-900 disabled:opacity-50"
            title="Email tenants automatically when their bill goes overdue"
          >
            <Bell className="w-4 h-4" />
            <span>Overdue reminders: {landlordSettings.notify_overdue ? 'On' : 'Off'}</span>
          </button>
          <button
            onClick={handleToggleAutopilot}
            disabled={savingAutopilot}
            className="flex items-center space-x-2 text-sm text-secondary-500 hover:text-secondary-900 disabled:opacity-50"
            title="Escalate overdue reminders automatically (friendly, then firm, then final) instead of repeating the same one"
          >
            <Bell className="w-4 h-4" />
            <span>Arrears autopilot: {landlordSettings.arrears_autopilot_enabled ? 'On' : 'Off'}</span>
          </button>
          {/* CHR-34 Phase C: Manage billing link for Stripe Pro accounts */}
          {stripeSubscription && (
            <button
              onClick={handleManageBilling}
              disabled={portalLoading}
              className="flex items-center space-x-2 text-sm text-secondary-500 hover:text-secondary-900 disabled:opacity-50"
              title="Manage your Pro subscription, invoices, and payment method"
            >
              {portalLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CreditCard className="w-4 h-4" />
              )}
              <span>Manage billing</span>
              <ExternalLink className="w-3 h-3 opacity-50" />
            </button>
          )}
        </div>
      </details>

      <div className="live-totals">
        <div className="card flex items-center space-x-3">
          <div className="w-10 h-10 bg-primary-100 rounded-lg flex items-center justify-center">
            <Wallet className="w-5 h-5 text-primary-600" />
          </div>
          <div>
            <p className="text-xs text-secondary-500 uppercase tracking-wide">Outstanding</p>
            <Money cents={totalOutstandingCents} className="text-xl text-secondary-900" />
          </div>
        </div>
        <div className="card flex items-center space-x-3">
          <div className="w-10 h-10 bg-danger-100 rounded-lg flex items-center justify-center">
            <AlertCircle className="w-5 h-5 text-danger-600" />
          </div>
          <div>
            <p className="text-xs text-secondary-500 uppercase tracking-wide">Overdue</p>
            <p className="text-xl font-semibold text-secondary-900 tabular-nums">{overdueCount}</p>
          </div>
        </div>
        <div className="card flex items-center space-x-3">
          <div className="w-10 h-10 bg-secondary-100 rounded-lg flex items-center justify-center">
            <CalendarClock className="w-5 h-5 text-secondary-600" />
          </div>
          <div>
            <p className="text-xs text-secondary-500 uppercase tracking-wide">Next due</p>
            {nextDueRow ? (
              <Link
                to={`/properties/${nextDueRow.bill.property_id}/tenants/${nextDueRow.split.tenant_id}`}
                className="text-xl font-semibold text-secondary-900 hover:text-primary-600"
              >
                {nextDueDate}
              </Link>
            ) : (
              <p className="text-xl font-semibold text-secondary-900">—</p>
            )}
          </div>
        </div>
      </div>
      {warnings.length > 0 && (
        <aside className="audit-note needs-review" aria-label="Bills to verify">
          <b>Check these bills before collecting payment</b>
          <p>Outstanding balances above use recorded shares. Compare each bill with your own payment history before making changes.</p>
          <ul>{warnings.map(({bill, allocated, missing}) => (
            <li key={bill.id} className="mt-2">
              <Link className="underline font-semibold" to={`/properties/${bill.property_id}?tab=${bill.bill_type === 'rent' ? 'rent' : 'utilities'}`}>
                {propertyById(bill.property_id)?.name} · {bill.bill_type} · {bill.billing_period_start} – {bill.billing_period_end}
              </Link>
              {' · '}<Money dollars={bill.total_amount} /> billed · {missing ? 'No shares recorded' : <><Money cents={allocated} /> allocated</>}
            </li>
          ))}</ul>
        </aside>
      )}
      <section aria-label="Property shortcuts" className="portfolio">
        <div className="live-title"><h2>Properties</h2><Link to="/properties">Manage all →</Link></div>
        <div className="portfolio-grid">
          {properties.slice(0, 3).map(property => {
            const count = tenants.filter(t => t.property_id === property.id && t.status !== 'former').length;
            const root = '/properties/' + property.id;
            const hasBills = bills.some(b => b.property_id === property.id);
            return <article key={property.id} className="card">
              <Link to={root}><b>{property.name || property.address}</b></Link>
              <p>{property.address}</p>
              <div className="flex gap-4 flex-wrap">
                <Link to={root}>{count ? count + (count === 1 ? ' tenant' : ' tenants') : 'Add tenants →'}</Link>
                <Link to={root + '?tab=rent'}>Rent</Link>
                <Link to={root + '?tab=utilities'}>{count && !hasBills ? 'Add first bill →' : 'Utilities'}</Link>
              </div>
            </article>;
          })}
        </div>
      </section>


      {allTenantBalances.length > 0 && (
        <div className="mb-8">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-secondary-500 uppercase tracking-wide">
              Who owes you {allTenantBalances.length > 1 ? `(${allTenantBalances.length})` : ''}
            </h2>
            {/* CHR-46: search across the full, uncapped list — replaces the
                old silent top-10 cutoff for portfolios with many tenants. */}
            {allTenantBalances.length > 5 && (
              <input
                type="text"
                value={balanceSearch}
                onChange={(e) => setBalanceSearch(e.target.value)}
                placeholder="Search tenant or property..."
                className="input-field text-sm py-1.5 w-56"
              />
            )}
          </div>
          <div className="card divide-y divide-secondary-100 p-0 overflow-hidden">
            {tenantBalances.length === 0 ? (
              <p className="text-sm text-secondary-500 px-6 py-4">No one matches "{balanceSearch}".</p>
            ) : (
              tenantBalances.map((row) => (
                <Link
                  key={`${row.propertyId}-${row.tenantName}`}
                  to={`/properties/${row.propertyId}/tenants/${row.tenantId}`}
                  className="flex items-center justify-between px-6 py-3 hover:bg-secondary-50 transition-colors duration-150"
                >
                  <p className="font-medium text-secondary-900">
                    {row.tenantName} <span className="text-secondary-400 font-normal">&middot; {row.propertyName}</span>
                    {row.maxDaysOverdue > 0 && (
                      <span className="ml-2 text-xs font-semibold text-danger-600">
                        {row.maxDaysOverdue} day{row.maxDaysOverdue === 1 ? '' : 's'} overdue
                      </span>
                    )}
                  </p>
                  <Money cents={row.cents} className="text-secondary-900" />
                </Link>
              ))
            )}
          </div>
        </div>
      )}

      {leasesEndingSoon.length > 0 && (
        <div className="mb-8">
          <h2 className="text-sm font-semibold text-secondary-500 uppercase tracking-wide mb-3">
            Leases ending soon ({leasesEndingSoon.length})
          </h2>
          <div className="card divide-y divide-secondary-100 p-0 overflow-hidden">
            {leasesEndingSoon.map(({ tenant, property, daysRemaining }) => (
              <div
                key={tenant.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4"
              >
                <div>
                  <Link
                    to={`/properties/${tenant.property_id}/tenants/${tenant.id}`}
                    className="font-medium text-secondary-900 hover:text-primary-600"
                  >
                    {property?.name || 'Property'} &middot; {tenant.name}
                  </Link>
                  <p className="text-sm text-secondary-500">
                    Lease ends {tenant.fixed_term_end} &middot; {daysRemaining} day{daysRemaining === 1 ? '' : 's'} away
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => handleConfirmMoveOut(tenant)}
                    className="text-sm text-danger-600 hover:text-danger-700 font-medium"
                  >
                    Confirm move-out
                  </button>
                  <Link
                    to={`/properties/${tenant.property_id}/tenants/${tenant.id}`}
                    className="text-sm text-primary-600 hover:text-primary-700 font-medium"
                  >
                    Extend
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="live-title">
        <h2>Needs attention</h2>
        <div className="flex items-center space-x-2">
          <select
            className="input-field text-sm py-1.5"
            aria-label="Filter by property" value={filterPropertyId}
            onChange={(e) => { setSelectedSplitIds([]); setFilterPropertyId(e.target.value); }}
          >
            <option value="all">All properties</option>
            {properties.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <select
            className="input-field text-sm py-1.5"
            aria-label="Filter by bill type" value={filterType}
            onChange={(e) => { setSelectedSplitIds([]); setFilterType(e.target.value); }}
          >
            <option value="all">Rent &amp; utilities</option>
            <option value="rent">Rent only</option>
            <option value="utility">Utilities only</option>
          </select>
        </div>
      </div>

      {/* 2026-08-13: bulk mark-paid — appears once at least one row is
          checked, so clearing a batch of reconciled payments doesn't mean
          clicking Mark Paid once per row. */}
      {workQueue.length > 0 && (
        <div className="flex items-center space-x-3 mb-2 text-sm">
          <label className="flex items-center space-x-2 text-secondary-500 cursor-pointer">
            <input
              type="checkbox"
              checked={workQueue.some(({ split }) => !split.payment_reported_at) && workQueue.every(({ split }) => split.payment_reported_at || selectedSplitIds.includes(split.id))}
              onChange={(e) =>
                setSelectedSplitIds(e.target.checked ? workQueue.filter(({ split }) => !split.payment_reported_at).map(({ split }) => split.id) : [])
              }
            />
            <span>Select all</span>
          </label>
          {selectedSplitIds.length > 0 && (
            <button
              onClick={() => handleBulkMarkPaid(workQueue)}
              disabled={bulkMarking}
              className="text-primary-600 hover:text-primary-700 font-medium disabled:opacity-50"
            >
              {bulkMarking ? 'Marking...' : `Mark ${selectedSplitIds.length} as paid`}
            </button>
          )}
        </div>
      )}

      {actionError && <p className="text-danger-600 text-sm mb-3">{actionError}</p>}

      {workQueue.length === 0 ? (
        <div className="card text-center py-16">
          <Inbox className="w-12 h-12 text-secondary-300 mx-auto mb-4" />
          <p className="text-secondary-600">
            {filterPropertyId !== 'all' || filterType !== 'all'
              ? 'Nothing outstanding matches this filter.'
              : 'All caught up — nothing outstanding right now.'}
          </p>
        </div>
      ) : (
        <div className="card divide-y divide-secondary-100 p-0 overflow-hidden">
          {workQueue.map(({ split, bill }) => {
            const property = propertyById(bill.property_id);
            const isOverdue = bill.due_date && bill.due_date < today;
            return (
              <div
                key={split.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4"
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    className="mt-1.5" aria-label={`Select ${bill.bill_type} for ${split.tenant_name}`}
                    disabled={!!split.payment_reported_at} checked={selectedSplitIds.includes(split.id)}
                    onChange={() => toggleSelectSplit(split.id)}
                  />
                  <div>
                    <Link
                      to={`/properties/${bill.property_id}/tenants/${split.tenant_id}`}
                      className="font-medium text-secondary-900 hover:text-primary-600"
                    >
                      {property?.name || 'Property'} &middot; {split.tenant_name}
                    </Link>
                    <p className="text-sm text-secondary-500 capitalize">
                      {bill.bill_type} bill{bill.due_date && <> &middot; {isOverdue ? 'was due' : 'due'} {bill.due_date}</>}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-3">
                  <div className="text-right">
                    <Money cents={remainingCents(split)} className="text-secondary-900" />
                    {Number(split.amount_paid) > 0 && <small> left</small>}
                    <OwedBreakdown split={split} />
                  </div>
                  <StatusBadge status={effectiveStatus(split, bill)} />
                  <SplitActions
                    split={split}
                    sendingSplitId={sendingSplitId}
                    onRevoke={handleRevokeLink}
                    onSetStatus={setBillSplitStatus}
                    onRecordPayment={recordPartialPayment}
                    onSendEmail={handleSendEmail}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default Dashboard;
