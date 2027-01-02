-- Administrative closure only. Never infer a last occupied day or record a payment.
alter table public.tenants add column closed_without_date_at timestamptz,
  add constraint settled_closure_has_no_date check (
    closed_without_date_at is null or (status='former' and move_out_date is null)
  );

create function public.workspace_close_settled(p jsonb) returns uuid
language plpgsql security invoker set search_path='' as $$
declare
  u uuid:=auth.uid(); t public.tenants; place uuid:=(p->>'property')::uuid;
begin
  if u is null or p->'confirmed' is distinct from 'true'::jsonb or p->'settled' is distinct from 'true'::jsonb
    then raise exception 'Confirm settlement'; end if;
  -- Match workspace_issue lock order. Recheck the ledger while holding the roster lock.
  perform 1 from public.properties where id=place and landlord_id=u for update;
  if not found then raise exception 'Review property'; end if;
  select * into strict t from public.tenants where landlord_id=u and id=(p->>'tenant')::uuid
    and property_id=place and updated_at=(p->>'version')::timestamptz
    and status='active' and move_out_date is null and closed_without_date_at is null
    and move_in_date<=(now() at time zone 'Australia/Melbourne')::date for update;
  perform 1 from public.bill_splits where tenant_id=t.id and landlord_id=u for update;
  if exists(
    select from public.bill_splits s left join public.bills b on b.id=s.bill_id and b.landlord_id=u
    where s.tenant_id=t.id and s.landlord_id=u and (
      b.property_id is distinct from place or b.status='draft' or b.needs_reissue
      or (s.carried_forward_into_split_id is null and s.status<>'paid' and s.owed_amount>coalesce(s.amount_paid,0))
      or (s.carried_forward_into_split_id is not null and not exists (
        select from public.bill_splits y where y.id=s.carried_forward_into_split_id and y.landlord_id=u and y.tenant_id=t.id))
    )
  ) or exists(
    select from public.bills b where b.property_id=place and b.landlord_id=u
      and (b.tenant_id=t.id or exists(select from public.bill_splits x where x.bill_id=b.id and x.tenant_id=t.id))
      and (b.status='draft' or b.needs_reissue or
        (select sum(s.owed_amount-s.carried_over_amount) from public.bill_splits s where s.bill_id=b.id and s.landlord_id=u)
          is distinct from b.total_amount)
  ) then raise exception 'Review open or incomplete charges'; end if;
  update public.tenants set status='former',closed_without_date_at=now(),updated_at=now()
    where id=t.id and landlord_id=u returning id into strict t.id;
  return t.id;
end $$;
revoke all on function public.workspace_close_settled(jsonb) from public,anon;
grant execute on function public.workspace_close_settled(jsonb) to authenticated;

-- Keep the missing-date guard for legacy records lacking explicit confirmation.
-- The reviewed roster and both weighted calculations must use the same exclusion.
create or replace function public.workspace_issue(p jsonb) returns uuid
language plpgsql security invoker set search_path='' as $$
declare
  u uuid:=auth.uid(); place uuid:=(p->>'property')::uuid; kind text:=p->>'kind';
  first_day date:=(p->>'start')::date; last_day date:=(p->>'end')::date; due date:=(p->>'due')::date;
  total bigint:=(p->>'cents')::bigint; bid uuid; draft uuid:=(p->>'draft')::uuid;
  roster int; inserted int; weight bigint; allocated bigint;
begin
  if u is null or (p->>'confirmed') is distinct from 'true' or kind is null or kind not in ('electricity','gas','internet','water','other')
    or first_day is null or last_day is null or first_day>last_day or due is null or not (isfinite(first_day) and isfinite(last_day) and isfinite(due))
    or total is null or total<=0 or total>9999999999 then raise exception 'Review bill'; end if;
  perform 1 from public.properties where id=place and landlord_id=u and updated_at=(p->>'version')::timestamptz for update;
  if not found or (public.check_entitlement('max_bills_per_month')->>'allowed')::boolean is not true then raise exception 'Property unavailable'; end if;
  if exists(select from public.bills where landlord_id=u and property_id=place and (bill_type=kind or kind=any(bill_types))
    and billing_period_start<=last_day and billing_period_end>=first_day)
    or exists(select from public.workspace_statements where landlord_id=u and property_id=place and period=date_trunc('month',last_day)::date)
    then raise exception 'Overlapping bill or closed statement'; end if;
  if draft is not null then
    update public.utility_drafts set state='claimed' where id=draft and property_id=place and state='pending' and not (summary ? 'confirmation');
    if not found then raise exception 'Review inbox'; end if;
  end if;
  perform 1 from public.tenants where landlord_id=u and property_id=place for update;
  if exists(select from public.tenants where landlord_id=u and property_id=place and status='former' and move_out_date is null and closed_without_date_at is null and move_in_date<=last_day)
    then raise exception 'Missing move-out date'; end if;
  select count(*), sum(number_of_occupants*case when kind='internet' then 1 else
    least(move_out_date,last_day)-greatest(move_in_date,first_day)+1 end)
    into roster,weight from public.tenants where closed_without_date_at is null and landlord_id=u and property_id=place and move_in_date<=last_day and (move_out_date is null or move_out_date>=first_day);
  if roster=0 or jsonb_array_length(p->'shares') is distinct from roster or
    (select count(distinct (x->>'tenant_id')::uuid) from jsonb_array_elements(p->'shares') x)<>roster then raise exception 'Review occupants'; end if;
  insert into public.bills(landlord_id,property_id,bill_type,bill_types,total_amount,billing_period_start,billing_period_end,due_date,status)
    values(u,place,kind,array[kind],total/100.0,first_day,last_day,due,'issued') returning id into bid;
  -- Validate the engine's reviewed cents, including tie-breaking in tenant id order. Never fill in a missing allocation.
  with occupants as (
    select t.*,case when kind='internet' then first_day else greatest(t.move_in_date,first_day) end as lo,
      case when kind='internet' then last_day else least(t.move_out_date,last_day) end as hi
    from public.tenants t where t.closed_without_date_at is null and t.landlord_id=u and t.property_id=place and t.move_in_date<=last_day and (t.move_out_date is null or t.move_out_date>=first_day)
  ), weighted as (
    select o.*,number_of_occupants*case when kind='internet' then 1 else hi-lo+1 end as units from occupants o
  ), amounts as (
    select w.*,units::double precision/weight*total as exact from weighted w
  ), ranked as (
    select a.*,row_number() over(order by exact-floor(exact) desc,id) as rank,sum(floor(exact)) over() as base from amounts a
  )
  insert into public.bill_splits(bill_id,landlord_id,tenant_id,tenant_name,room,number_of_occupants,occupancy_days,person_days,percentage,owed_amount,occupancy_start,occupancy_end)
    select bid,u,r.id,r.name,r.room,r.number_of_occupants,r.hi-r.lo+1,r.units,x.percentage,x.owed_amount,r.lo,r.hi
    from ranked r join jsonb_to_recordset(p->'shares') x(tenant_id uuid,owed_amount numeric,percentage numeric,person_days int,occupancy_start date,occupancy_end date)
      on r.id=x.tenant_id where x.person_days=r.units and x.occupancy_start=r.lo and x.occupancy_end=r.hi
      and abs(x.percentage-r.units*100.0/weight)<=0.005001 and x.owed_amount>=0
      and x.owed_amount*100=floor(r.exact)+case when r.rank<=total-r.base then 1 else 0 end;
  get diagnostics inserted=row_count;
  select sum(owed_amount-carried_over_amount)*100 into allocated from public.bill_splits where bill_id=bid and landlord_id=u;
  if inserted<>roster or allocated is distinct from total then raise exception 'Review split again'; end if;
  insert into public.workspace_imports(id,landlord_id,supplier,fingerprint,debit_date,provider_due,issue_date)
    values(bid,u,btrim(p->>'supplier'),p->>'digest',(p->>'debit')::date,(p->>'providerDue')::date,(p->>'issue')::date);
  insert into public.bill_events(bill_id,event_type,actor_type,actor_id,payload) values(bid,'issued','landlord',u,jsonb_build_object('source','supplier inbox'));
  return bid;
end $$;
