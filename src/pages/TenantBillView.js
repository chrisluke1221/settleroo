import React, { useEffect, useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { CheckCircle, Receipt, Calendar, Users, CalendarDays, Paperclip, Mail } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import TenantShell from '../components/TenantShell';
import { remainingCents } from '../lib/paymentStatus';
import Money from '../components/Money';

const TenantBillView = () => {
  const { token } = useParams();
  const [split, setSplit] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: rpcError } = await supabase.rpc('get_tenant_payment_bill', { p_token: token });
    if (rpcError || !data || data.length === 0) {
      setError('This bill link is invalid or has expired.');
      setLoading(false);
      return;
    }
    setSplit({ ...data[0], carried_forward_into_split_id: data[0].carried_forward });
    setLoading(false);

    // A logged-in session here is the landlord previewing their own link —
    // don't let that flip pending -> viewed, since tenants never have
    // accounts and the "viewed" signal only means something if it's real.
    const { data: sessionData } = await supabase.auth.getSession();
    if (data[0].status === 'pending' && !sessionData?.session) {
      await supabase.rpc('mark_bill_split_viewed', { p_token: token });
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const [reviewing, setReviewing] = useState(false);
  const handleReport = async () => {
    if (confirming || split.payment_reported_at) return;
    setConfirming(true);
    try {
      const { data, error: failure } = await supabase.rpc('report_bill_payment', {
        p_token: token, p_remaining_cents: remainingCents(split),
      });
      if (failure || !data) throw new Error();
      setSplit(prev => ({ ...prev, payment_reported_at: data }));
      setReviewing(false);
    } catch {
      setError('We couldn’t verify your report. Refresh this link to check the balance. If it has expired, ask your landlord for a new link.');
    } finally {
      setConfirming(false);
    }
  };

  const [openingAttachment, setOpeningAttachment] = useState(false);
  const handleViewAttachment = async () => {
    setOpeningAttachment(true);
    const { data, error: fnError } = await supabase.functions.invoke('get-bill-attachment-url', {
      body: { token },
    });
    setOpeningAttachment(false);
    if (fnError || data?.error || !data?.url) {
      console.error('Failed to open attachment:', fnError || data?.error);
      return;
    }
    window.open(data.url, '_blank', 'noopener,noreferrer');
  };

  const noindexHelmet = (
    <Helmet defer={false}>
      <meta name="robots" content="noindex" />
    </Helmet>
  );

  if (loading) {
    return (
      <TenantShell>
        {noindexHelmet}
        <p className="text-secondary-600">Loading...</p>
      </TenantShell>
    );
  }

  if (error) {
    return (
      <TenantShell>
        {noindexHelmet}
        <div className="card max-w-md w-full text-center">
          <p className="text-danger-600">{error}</p>
        </div>
      </TenantShell>
    );
  }

  const totalPersonDays = split.bill_total_person_days;
  const otherTenantCount = split.bill_tenant_count - 1;

  // Round 2: carry-forward breakdown — an unresolved remainder from an
  // earlier unpaid bill rolled into this one's total, shown explicitly
  // rather than folded silently into one opaque number.
  const carriedOver = Number(split.carried_over_amount || 0);
  const amountPaid = Number(split.amount_paid || 0);
  const carryForwardSourceLabel = (() => {
    const sources = split.carry_forward_sources;
    if (!Array.isArray(sources) || sources.length === 0) return null;
    if (sources.length > 1) return `${sources.length} earlier bills`;
    const [source] = sources;
    const month = new Date(`${source.billing_period_start}T00:00:00Z`).toLocaleString('en-AU', {
      month: 'short',
      timeZone: 'UTC',
    });
    return `${source.bill_type} bill (${month})`;
  })();

  return (
    <TenantShell propertyName={split.property_name} landlordName={split.landlord_name}>
      {noindexHelmet}
      <div className="card max-w-lg w-full">
        <div className="w-12 h-12 bg-primary-100 rounded-lg flex items-center justify-center mb-4">
          <Receipt className="w-6 h-6 text-primary-600" />
        </div>
        <h1 className="text-2xl font-bold text-secondary-900 capitalize mb-1">{split.bill_type} Bill</h1>
        <p className="text-secondary-600 mb-1">
          Billing period: {split.billing_period_start} to {split.billing_period_end}
        </p>
        <p className="text-secondary-500 text-sm mb-6">Hi {split.tenant_name}, here's exactly how your share was calculated.</p>

        {/* Headline amount */}
        <div className="bg-primary-50 border border-primary-100 rounded-lg p-4 mb-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-secondary-600">Remaining</p>
              <Money cents={remainingCents(split)} as="p" className="text-3xl text-primary-700" />
            </div>
            <div className="text-right">
              <p className="text-sm text-secondary-600">Bill total</p>
              <Money dollars={split.total_amount} as="p" className="text-lg text-secondary-900" />
            </div>
          </div>
          {carriedOver > 0 && (
            <p className="text-sm text-secondary-700 mt-3 pt-3 border-t border-primary-100">
              <Money dollars={Number(split.owed_amount) - carriedOver} className="font-semibold text-secondary-900" />{' '}
              this bill + <Money dollars={carriedOver} className="font-semibold text-secondary-900" /> carried over
              {carryForwardSourceLabel && <> from your {carryForwardSourceLabel}</>}
            </p>
          )}
          {amountPaid > 0 && split.status !== 'paid' && (
            <p className={`text-sm text-secondary-700 ${carriedOver > 0 ? 'mt-1' : 'mt-3 pt-3 border-t border-primary-100'}`}>
              You've paid <Money dollars={amountPaid} className="font-semibold text-secondary-900" /> so far —{' '}
              <Money cents={remainingCents(split)} className="font-semibold text-secondary-900" /> still
              owing
            </p>
          )}
        </div>

        {/* Step-by-step calculation */}
        <div className="border border-secondary-200 rounded-lg overflow-hidden mb-6">
          <div className="bg-secondary-50 px-4 py-2 border-b border-secondary-200">
            <p className="text-xs font-semibold text-secondary-600 uppercase tracking-wide">How this was calculated</p>
          </div>
          {split.rate_breakdown ? (
            <div className="divide-y divide-secondary-100 text-sm">
              {split.rate_breakdown.map((seg, i) => (
                <div key={i} className="flex items-start justify-between px-4 py-3">
                  <div className="flex items-start space-x-2">
                    <CalendarDays className="w-4 h-4 text-secondary-400 mt-0.5" />
                    <div>
                      <p className="text-secondary-900 font-medium">
                        <Money cents={seg.amountCents} className="text-secondary-900" />/{seg.frequency} rate
                      </p>
                      <p className="text-secondary-500">
                        {seg.from} to {seg.to} ({seg.days} day{seg.days === 1 ? '' : 's'})
                      </p>
                    </div>
                  </div>
                  <Money cents={seg.cents} className="text-secondary-900 whitespace-nowrap" />
                </div>
              ))}
              <div className="flex items-center justify-between px-4 py-3 bg-secondary-50">
                <span className="text-secondary-700">Total rent for this period</span>
                <Money dollars={split.owed_amount} className="text-primary-700 whitespace-nowrap" />
              </div>
            </div>
          ) : split.bill_type === 'internet' ? (
            // Round C: flat per-person explanation for internet bills
            <div className="divide-y divide-secondary-100 text-sm">
              {otherTenantCount > 0 && (
                <div className="flex items-start justify-between px-4 py-3">
                  <div className="flex items-start space-x-2">
                    <Users className="w-4 h-4 text-secondary-400 mt-0.5" />
                    <div>
                      <p className="text-secondary-900 font-medium">
                        Sharing this bill with {otherTenantCount} other tenant{otherTenantCount === 1 ? '' : 's'}
                      </p>
                      <p className="text-secondary-500">
                        Internet is a fixed monthly service — the cost is shared equally by the number of
                        people in the house, regardless of when anyone moved in or out during the period.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-start justify-between px-4 py-3">
                <div className="flex items-start space-x-2">
                  <Users className="w-4 h-4 text-secondary-400 mt-0.5" />
                  <div>
                    <p className="text-secondary-900 font-medium">Occupants in your room</p>
                    <p className="text-secondary-500">Room: {split.room}</p>
                  </div>
                </div>
                <span className="font-medium text-secondary-900 whitespace-nowrap tabular-nums">{split.number_of_occupants}</span>
              </div>

              {Array.isArray(split.peer_splits) && split.peer_splits.length > 1 && (
                <div className="px-4 py-3">
                  <p className="text-xs font-semibold text-secondary-600 uppercase tracking-wide mb-2">
                    Everyone's share
                  </p>
                  <div className="space-y-1.5">
                    {split.peer_splits.map((peer) => {
                      const isYou = peer.id === split.id;
                      return (
                        <div key={peer.id} className="flex items-center justify-between text-sm">
                          <span className={isYou ? 'font-semibold text-secondary-900' : 'text-secondary-700'}>
                            {isYou ? 'You' : peer.tenant_name}
                          </span>
                          <span className="text-secondary-500">
                            {peer.number_of_occupants} person{peer.number_of_occupants === 1 ? '' : 's'}
                          </span>
                          <span className="font-medium text-secondary-900 tabular-nums">{peer.percentage}%</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="px-4 py-3 bg-secondary-50">
                <div className="flex items-center justify-between">
                  <span className="text-secondary-700">
                    Your share = {split.number_of_occupants} person{split.number_of_occupants === 1 ? '' : 's'} &divide; {totalPersonDays} total
                  </span>
                  <span className="font-semibold text-secondary-900 whitespace-nowrap tabular-nums">{split.percentage}%</span>
                </div>
                <p className="text-secondary-400 text-xs mt-0.5">
                  {totalPersonDays} = total number of people in the house this period
                </p>
              </div>

              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-secondary-700">
                  Your amount = {split.percentage}% &times; <Money dollars={split.total_amount} />
                </span>
                <Money
                  dollars={Number(split.owed_amount) - carriedOver}
                  className="text-primary-700 whitespace-nowrap"
                />
              </div>
              {carriedOver > 0 && (
                <div className="flex items-center justify-between px-4 py-3 bg-secondary-50">
                  <span className="text-secondary-700">
                    Carried over from your {carryForwardSourceLabel || 'earlier bill'}
                  </span>
                  <Money dollars={carriedOver} className="text-primary-700 whitespace-nowrap" />
                </div>
              )}
            </div>
          ) : (
            // Default: occupancy-day-weighted explanation
            <div className="divide-y divide-secondary-100 text-sm">
              {otherTenantCount > 0 && (
                <div className="flex items-start justify-between px-4 py-3">
                  <div className="flex items-start space-x-2">
                    <Users className="w-4 h-4 text-secondary-400 mt-0.5" />
                    <div>
                      <p className="text-secondary-900 font-medium">
                        Sharing this bill with {otherTenantCount} other tenant{otherTenantCount === 1 ? '' : 's'}
                      </p>
                      <p className="text-secondary-500">
                        If everyone's tenancy covers the whole period, this splits equally by headcount. If
                        someone moved in or out partway through, their share reflects only the days their
                        tenancy actually covered — not a flat split.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex items-start justify-between px-4 py-3">
                <div className="flex items-start space-x-2">
                  <CalendarDays className="w-4 h-4 text-secondary-400 mt-0.5" />
                  <div>
                    <p className="text-secondary-900 font-medium">Your occupancy in this bill period</p>
                    <p className="text-secondary-500">{split.occupancy_start} to {split.occupancy_end}</p>
                  </div>
                </div>
                <span className="font-medium text-secondary-900 whitespace-nowrap tabular-nums">{split.occupancy_days} days</span>
              </div>

              <div className="flex items-start justify-between px-4 py-3">
                <div className="flex items-start space-x-2">
                  <Users className="w-4 h-4 text-secondary-400 mt-0.5" />
                  <div>
                    <p className="text-secondary-900 font-medium">Occupants in your room</p>
                    <p className="text-secondary-500">Room: {split.room}</p>
                  </div>
                </div>
                <span className="font-medium text-secondary-900 whitespace-nowrap tabular-nums">{split.number_of_occupants}</span>
              </div>

              <div className="flex items-center justify-between px-4 py-3 bg-secondary-50">
                <span className="text-secondary-700">
                  Your days this period = {split.occupancy_days} days &times; {split.number_of_occupants} occupant
                  {split.number_of_occupants === 1 ? '' : 's'}
                </span>
                <span className="font-semibold text-secondary-900 whitespace-nowrap tabular-nums">{split.person_days}</span>
              </div>

              {Array.isArray(split.peer_splits) && split.peer_splits.length > 1 && (
                <div className="px-4 py-3">
                  <p className="text-xs font-semibold text-secondary-600 uppercase tracking-wide mb-2">
                    Everyone's days this period
                  </p>
                  <div className="space-y-1.5">
                    {split.peer_splits.map((peer) => {
                      const isYou = peer.id === split.id;
                      return (
                        <div key={peer.id}>
                          <div className="flex items-center justify-between text-sm">
                            <span className={isYou ? 'font-semibold text-secondary-900' : 'text-secondary-700'}>
                              {isYou ? 'You' : peer.tenant_name}
                            </span>
                            <span className="text-secondary-500">
                              {peer.occupancy_days} day{peer.occupancy_days === 1 ? '' : 's'}
                            </span>
                            <span className="font-medium text-secondary-900 tabular-nums">{peer.percentage}%</span>
                          </div>
                          {/* CHR-21/CHR-39: a negotiated absence lowers this
                              peer's share — show it plainly so the number
                              never looks unexplained. */}
                          {Array.isArray(peer.exceptions) && peer.exceptions.map((exception, i) => (
                            <p key={i} className="text-xs text-secondary-500 pl-0 mt-0.5">
                              {isYou ? 'Your' : `${peer.tenant_name}'s`} share was reduced for an agreed absence{' '}
                              {exception.exception_start} to {exception.exception_end}
                              {exception.reason ? ` (${exception.reason})` : ''}
                            </p>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="px-4 py-3 bg-secondary-50">
                <div className="flex items-center justify-between">
                  <span className="text-secondary-700">
                    Your share = {split.person_days} days &divide; {totalPersonDays} days
                  </span>
                  <span className="font-semibold text-secondary-900 whitespace-nowrap tabular-nums">{split.percentage}%</span>
                </div>
                <p className="text-secondary-400 text-xs mt-0.5">
                  {totalPersonDays} = every tenant's days this period, added together
                </p>
              </div>

              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-secondary-700">
                  Your amount = {split.percentage}% &times; <Money dollars={split.total_amount} />
                </span>
                <Money
                  dollars={Number(split.owed_amount) - carriedOver}
                  className="text-primary-700 whitespace-nowrap"
                />
              </div>
              {carriedOver > 0 && (
                <div className="flex items-center justify-between px-4 py-3 bg-secondary-50">
                  <span className="text-secondary-700">
                    Carried over from your {carryForwardSourceLabel || 'earlier bill'}
                  </span>
                  <Money dollars={carriedOver} className="text-primary-700 whitespace-nowrap" />
                </div>
              )}
            </div>
          )}
        </div>

        {split.due_date && (
          <p className="flex items-center text-sm text-secondary-600 mb-4">
            <Calendar className="w-4 h-4 mr-2" />
            Due {split.due_date}
          </p>
        )}

        {split.attachment_path && (
          <button
            onClick={handleViewAttachment}
            disabled={openingAttachment}
            className="flex items-center text-sm text-primary-600 hover:text-primary-700 mb-6 disabled:opacity-50"
          >
            <Paperclip className="w-4 h-4 mr-2" />
            {openingAttachment ? 'Opening...' : `View original bill (${split.attachment_name || 'attachment'})`}
          </button>
        )}

        <div aria-live="polite">
          {split.status === 'paid' ? (
            <p className="bg-success-50 text-success-700 rounded-lg p-4"><CheckCircle className="inline w-5 h-5" /> Payment recorded</p>
          ) : split.carried_forward ? (
            <p>This balance moved to a newer bill. Please check the latest statement.</p>
          ) : split.under_review || !remainingCents(split) ? (
            <p>There’s no transfer to report here. Contact your landlord with any questions.</p>
          ) : split.payment_reported_at ? (
            <div className="bg-primary-50 rounded-lg p-4">
              <strong>Transfer reported · Awaiting confirmation</strong>
              <p className="text-sm mt-2">Your landlord will check the transfer. The balance stays visible until they record it. Please don’t pay twice.</p>
              <button onClick={load} className="btn-secondary mt-3">Check status</button>
            </div>
          ) : reviewing ? (
            <div className="bg-primary-50 rounded-lg p-4">
              <p>Have you already sent a transfer for this bill? Your landlord will verify the amount received.</p>
              <button className="btn-primary mt-3" disabled={confirming} onClick={handleReport}>{confirming ? 'Reporting…' : 'Yes, report transfer'}</button>
              <button className="btn-secondary mt-3 ml-2" disabled={confirming} onClick={() => setReviewing(false)}>Cancel</button>
            </div>
          ) : (
            <>
              <button className="btn-primary w-full" onClick={() => setReviewing(true)}>Report a transfer</button>
              <p className="text-sm text-secondary-600 mt-3 text-center">Use this after paying your landlord directly. No money moves here.</p>
            </>
          )}
        </div>

        {split.landlord_email && (
          <p className="text-center mt-3">
            <a
              href={`mailto:${split.landlord_email}?subject=${encodeURIComponent(`Question about my ${split.bill_type} bill`)}`}
              className="inline-flex items-center text-xs text-secondary-500 hover:text-primary-600"
            >
              <Mail className="w-3 h-3 mr-1" />
              Something look wrong? Email {split.landlord_name}
            </a>
          </p>
        )}
      </div>
    </TenantShell>
  );
};

export default TenantBillView;
