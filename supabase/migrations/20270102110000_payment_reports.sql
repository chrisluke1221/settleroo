-- No historical changes. A report is a request to reconcile a specific balance.
alter table public.bill_splits add column payment_reported_at timestamptz;
alter table public.bill_events drop constraint bill_events_event_type_check;
alter table public.bill_events add constraint bill_events_event_type_check
  check(event_type in ('issued','sent','viewed','claimed_paid','confirmed','reissued','token_revoked',
   'token_regenerated','email_resent','partial_payment_recorded','reminder_sent','payment_report_dismissed'));

-- Retire the unsafe write, including for already open tabs. A legacy success response
-- would incorrectly tell that client the bill was paid. Preserve existing token URLs.
drop function public.mark_bill_split_paid(uuid);

create function public.get_tenant_payment_bill(p_token uuid) returns setof jsonb
language sql security definer set search_path='' as $$
  select to_jsonb(v) || jsonb_build_object(
     'payment_reported_at',s.payment_reported_at,
     'carried_forward',s.carried_forward_into_split_id is not null,
     'under_review',b.needs_reissue)
  from public.get_bill_split_by_token(p_token) v
  join public.bill_splits s on s.id=v.id
  join public.bills b on b.id=s.bill_id and b.landlord_id=s.landlord_id
  where s.access_token=p_token and s.expires_at>clock_timestamp() and b.status<>'draft';
$$;

create function public.report_bill_payment(p_token uuid,p_remaining_cents bigint) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare s public.bill_splits; reported timestamptz;
begin
  select * into s from public.bill_splits where access_token=p_token and expires_at>clock_timestamp()
    and status in ('pending','viewed') and carried_forward_into_split_id is null
    and (owed_amount-amount_paid)*100=p_remaining_cents and p_remaining_cents>0 for update;
  if not found then raise exception 'Refresh this bill'; end if;
  perform 1 from public.bills b where b.id=s.bill_id and b.landlord_id=s.landlord_id
    and b.status='issued' and not b.needs_reissue for share;
  if not found or s.expires_at<=clock_timestamp() then raise exception 'Refresh this bill'; end if;
  if s.payment_reported_at is not null then return s.payment_reported_at; end if;
  update public.bill_splits set payment_reported_at=clock_timestamp()
    where id=s.id and access_token=p_token and expires_at>clock_timestamp()
    returning payment_reported_at into strict reported;
  insert into public.bill_events(bill_id,event_type,actor_type,payload)
    values(s.bill_id,'claimed_paid','tenant',jsonb_build_object('split_id',s.id,
      'reported_at',reported,'remaining_cents',p_remaining_cents));
  return reported;
end $$;

-- Prevent a stale manual payment or batch action resolving a newly reported transfer.
create function public.protect_pending_report() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.payment_reported_at is not null and new.payment_reported_at is not null and
    (new.status='paid' or new.amount_paid is distinct from old.amount_paid or
     new.owed_amount is distinct from old.owed_amount or new.carried_forward_into_split_id is not null)
    then raise exception 'Review the reported transfer first'; end if;
  return new;
end $$;
create trigger protect_pending_report before update on public.bill_splits
  for each row execute function public.protect_pending_report();

-- Owner approval is separate from the tenant token. One pending report can be
-- reconciled once. An actual receipt can be smaller than the reported balance.
create function public.workspace_review_report(p jsonb) returns uuid
language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); s public.bill_splits; b public.bills;
  d date:=(p->>'day')::date; c bigint:=(p->>'cents')::bigint; new_paid numeric; event text;
begin
  if u is null or p->'confirmed' is distinct from 'true'::jsonb then raise exception 'Confirm review'; end if;
  perform 1 from public.tenants where id=(p->>'tenant')::uuid and landlord_id=u
    and property_id=(p->>'property')::uuid and updated_at=(p->>'version')::timestamptz for update;
  if not found then raise exception 'Review this tenant again'; end if;
  select * into strict s from public.bill_splits where id=(p->>'split')::uuid and landlord_id=u
    and tenant_id=(p->>'tenant')::uuid and payment_reported_at=(p->>'reported')::timestamptz
    and status in ('pending','viewed') and carried_forward_into_split_id is null
    and owed_amount*100=(p->>'owed')::bigint and amount_paid*100=(p->>'paid')::bigint for update;
  select * into strict b from public.bills where id=s.bill_id and property_id=(p->>'property')::uuid
    and landlord_id=u and status='issued' for update;
  if p->>'action'='dismiss' then
    update public.bill_splits set payment_reported_at=null where id=s.id and landlord_id=u;
    event:='payment_report_dismissed';
  elsif p->>'action'='payment' then
    new_paid:=s.amount_paid+c/100.0;
    if d is null or not isfinite(d) or d>(now() at time zone 'Australia/Melbourne')::date
      or c is null or c<=0 or new_paid>s.owed_amount or b.needs_reissue or
      (select sum(owed_amount-carried_over_amount) from public.bill_splits where bill_id=b.id and landlord_id=u)
        is distinct from b.total_amount then raise exception 'Review amount and date'; end if;
    update public.bill_splits set payment_reported_at=null, amount_paid=new_paid,
      status=case when new_paid=s.owed_amount then 'paid' else status end,
      paid_at=case when new_paid=s.owed_amount then d+time '12:00' at time zone 'Australia/Melbourne' else null end
      where id=s.id and landlord_id=u;
    event:=case when new_paid=s.owed_amount then 'confirmed' else 'partial_payment_recorded' end;
  else raise exception 'Unknown decision'; end if;
  insert into public.bill_events(bill_id,event_type,actor_type,actor_id,payload)
    values(b.id,event,'landlord',u,jsonb_build_object('split_id',s.id,'reported_at',s.payment_reported_at) ||
      case when event='payment_report_dismissed' then '{}'::jsonb else
      jsonb_build_object('amount_paid',new_paid,'received_on',d,'delta_cents',c) end);
  return s.id;
end $$;
revoke all on function public.get_tenant_payment_bill(uuid),public.report_bill_payment(uuid,bigint),
  public.workspace_review_report(jsonb),public.protect_pending_report() from public,anon,authenticated;
grant execute on function public.get_tenant_payment_bill(uuid),public.report_bill_payment(uuid,bigint) to anon,authenticated;
grant execute on function public.workspace_review_report(jsonb) to authenticated;

-- Renew access with a different token. Never bring an expired URL back to life.
create or replace function public.revoke_bill_split_token(p_split_id uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare fresh uuid;
begin
  update public.bill_splits set access_token=gen_random_uuid(),expires_at=clock_timestamp()+interval '90 days'
    where id=p_split_id and landlord_id=auth.uid() returning access_token into strict fresh;
  return fresh;
end $$;
revoke all on function public.revoke_bill_split_token(uuid) from public,anon;
grant execute on function public.revoke_bill_split_token(uuid) to authenticated;
