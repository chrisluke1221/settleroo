-- Private intake only. Neither table participates in bills, balances or delivery.
begin;

create table public.utility_inboxes (
  property_id uuid primary key references public.properties(id) on delete cascade,
  address_key uuid not null unique default gen_random_uuid(),
  ai_labels boolean not null default false
);

create table public.utility_drafts (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references public.properties(id) on delete cascade,
  received_at timestamptz not null default now(),
  message_id uuid not null unique,
  fingerprint text not null,
  invoice_key text,
  summary jsonb not null check (jsonb_typeof(summary) = 'object'),
  state text not null default 'pending' check (state in ('pending','archived','claimed')),
  unique(property_id, fingerprint)
);
create index utility_drafts_queue on public.utility_drafts(property_id, state, received_at desc);
-- Different versions of an invoice can be reviewed, but only one can be claimed.
create unique index utility_drafts_single_claim on public.utility_drafts(property_id, invoice_key)
  where state = 'claimed' and invoice_key is not null;

alter table public.utility_inboxes enable row level security;
alter table public.utility_drafts enable row level security;
revoke all on public.utility_inboxes, public.utility_drafts from public, anon, authenticated;
grant select, delete, insert(property_id), update(ai_labels) on public.utility_inboxes to authenticated;
grant select, update(state) on public.utility_drafts to authenticated;
grant select on public.utility_inboxes to service_role;
grant select, insert on public.utility_drafts to service_role;

create policy inbox_owner_read on public.utility_inboxes for select to authenticated
  using (exists (select 1 from public.properties p where p.id = property_id and p.landlord_id = auth.uid()));
create policy inbox_owner_stop on public.utility_inboxes for delete to authenticated
  using (exists (select 1 from public.properties p where p.id = property_id and p.landlord_id = auth.uid()));
create policy inbox_owner_enable on public.utility_inboxes for insert to authenticated
  with check (exists (select 1 from public.properties p where p.id = property_id and p.landlord_id = auth.uid())
    and (public.check_entitlement('email_ingestion')->>'allowed')::boolean);
create policy inbox_owner_settings on public.utility_inboxes for update to authenticated
  using (exists (select 1 from public.properties p where p.id = property_id and p.landlord_id = auth.uid()))
  with check (exists (select 1 from public.properties p where p.id = property_id and p.landlord_id = auth.uid())
    and (not ai_labels or (public.check_entitlement('email_ingestion')->>'allowed')::boolean));

create policy draft_owner_read on public.utility_drafts for select to authenticated
  using ((public.check_entitlement('email_ingestion')->>'allowed')::boolean and exists (select 1 from public.properties p where p.id = property_id and p.landlord_id = auth.uid()));
create policy draft_owner_finish on public.utility_drafts for update to authenticated
  using (state = 'pending' and exists (
    select 1 from public.properties p where p.id = property_id and p.landlord_id = auth.uid()))
  with check (exists (select 1 from public.properties p where p.id = property_id and p.landlord_id = auth.uid())
    and (state = 'archived' or (state = 'claimed' and
      (public.check_entitlement('email_ingestion')->>'allowed')::boolean)));

-- Service lookup only resolves an address provisioned by its owner.
-- Entitlement runs in the owner's session on activation, review and claim.
create function public.resolve_utility_inbox(p_key uuid)
returns table (property_id uuid, address text, ai_labels boolean)
language sql security invoker set search_path = '' as $$
  select i.property_id,p.address,false
  from public.utility_inboxes i join public.properties p on p.id=i.property_id
  where i.address_key=p_key
$$;
revoke all on function public.resolve_utility_inbox(uuid) from public, anon, authenticated;
grant execute on function public.resolve_utility_inbox(uuid) to service_role;

create table public.workspace_imports (
  id uuid primary key references public.bills(id) on delete cascade,
  landlord_id uuid not null references auth.users(id) on delete cascade,
  supplier text not null check(length(supplier) between 1 and 100),
  fingerprint text check(length(fingerprint)<=128),
  debit_date date, provider_due date, issue_date date,
  unique(landlord_id,fingerprint)
);
create table public.workspace_statements (
  id uuid primary key default gen_random_uuid(),
  landlord_id uuid not null references auth.users(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  period date not null, lines jsonb not null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz, provider_id uuid,
  unique(landlord_id,tenant_id,period)
);
alter table public.workspace_imports enable row level security;
alter table public.workspace_statements enable row level security;
revoke all on public.workspace_imports,public.workspace_statements from public,anon,authenticated,service_role;
grant select on public.workspace_imports,public.workspace_statements to authenticated;
grant insert on public.workspace_imports to authenticated;
create policy read_import on public.workspace_imports for select to authenticated using (landlord_id=auth.uid());
create policy save_import on public.workspace_imports for insert to authenticated
 with check (landlord_id=auth.uid() and exists(select from public.bills b where b.id=workspace_imports.id and b.landlord_id=auth.uid()));
create policy read_statement on public.workspace_statements for select to authenticated using (landlord_id=auth.uid());

create function public.workspace_tenancy(p jsonb) returns uuid
language plpgsql security invoker set search_path='' as $$
declare
  u uuid:=auth.uid(); t public.tenants; s public.bill_splits; b public.bills;
  d date:=(p->>'day')::date; today date:=(now() at time zone 'Australia/Melbourne')::date;
  c int:=(p->>'cents')::int; new_paid numeric;
begin
  if (p->>'confirmed') is distinct from 'true' or u is null or d is null or not isfinite(d) then raise exception 'Review required'; end if;
  select * into strict t from public.tenants where id=(p->>'tenant')::uuid and landlord_id=u
    and updated_at=(p->>'version')::timestamptz for update;
  if p->>'action'='payment' then
    select * into strict s from public.bill_splits where id=(p->>'split')::uuid and landlord_id=u
      and tenant_id=t.id and status in ('pending','viewed') and carried_forward_into_split_id is null
      and owed_amount*100=(p->>'owed')::bigint and amount_paid*100=(p->>'paid')::bigint for update;
    select * into strict b from public.bills where id=s.bill_id and property_id=t.property_id and landlord_id=u
      and bill_type='rent' and status='issued' and not needs_reissue for update;
    new_paid:=s.amount_paid+c/100.0;
    if d>today or c is null or c<=0 or new_paid>s.owed_amount or
      (select sum(owed_amount-carried_over_amount) from public.bill_splits where bill_id=b.id and landlord_id=u) is distinct from b.total_amount
      then raise exception 'Check payment and bill'; end if;
    update public.bill_splits set amount_paid=new_paid,
      status=case when new_paid=s.owed_amount then 'paid' else status end,
      paid_at=case when new_paid=s.owed_amount then d+time '12:00' at time zone 'Australia/Melbourne' else null end
      where id=s.id and landlord_id=u;
    insert into public.bill_events(bill_id,event_type,actor_type,actor_id,payload) values
      (b.id,case when new_paid=s.owed_amount then 'confirmed' else 'partial_payment_recorded' end,
       'landlord',u,jsonb_build_object('split_id',s.id,'amount_paid',new_paid,'received_on',d,'delta_cents',c));
  else
    perform 1 from public.rent_rates where tenant_id=t.id and landlord_id=u for update;
    if t.status<>'active' or d<t.move_in_date or
      (select coalesce(jsonb_agg(jsonb_build_array(id,amount_cents,frequency,effective_from,effective_to) order by effective_from),'[]'::jsonb)
       from public.rent_rates where tenant_id=t.id and landlord_id=u) is distinct from p->'rates'
      then raise exception 'Review tenancy again'; end if;
    if p->>'action'='schedule' then
      if d<today or d>t.move_out_date or exists(select from public.rent_rates where tenant_id=t.id and effective_from>=d)
         or exists(select from public.bills x where x.landlord_id=u and x.bill_type='rent' and x.billing_period_end>=d
          and (x.tenant_id=t.id or exists(select from public.bill_splits y where y.bill_id=x.id and y.tenant_id=t.id)))
         then raise exception 'Choose an unbilled date'; end if;
      update public.rent_rates set effective_to=d-1 where tenant_id=t.id and landlord_id=u and (effective_to is null or effective_to>=d);
      insert into public.rent_rates(tenant_id,landlord_id,amount_cents,frequency,effective_from,effective_to)
        values(t.id,u,c,p->>'frequency',d,t.move_out_date);
    elsif p->>'action'='move-out' then
      if d>today or exists(select from public.rent_rates where tenant_id=t.id and effective_from>d)
        then raise exception 'Review later rates'; end if;
      update public.rent_rates set effective_to=d where tenant_id=t.id and landlord_id=u and (effective_to is null or effective_to>d);
      update public.tenants set move_out_date=d,status='former' where id=t.id and landlord_id=u;
    else raise exception 'Unknown action'; end if;
  end if;
  return t.id;
end $$;

create function public.workspace_issue(p jsonb) returns uuid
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
  if exists(select from public.tenants where landlord_id=u and property_id=place and status='former' and move_out_date is null and move_in_date<=last_day)
    then raise exception 'Missing move-out date'; end if;
  select count(*), sum(number_of_occupants*case when kind='internet' then 1 else
    least(move_out_date,last_day)-greatest(move_in_date,first_day)+1 end)
    into roster,weight from public.tenants where landlord_id=u and property_id=place and move_in_date<=last_day and (move_out_date is null or move_out_date>=first_day);
  if roster=0 or jsonb_array_length(p->'shares') is distinct from roster or
    (select count(distinct (x->>'tenant_id')::uuid) from jsonb_array_elements(p->'shares') x)<>roster then raise exception 'Review occupants'; end if;
  insert into public.bills(landlord_id,property_id,bill_type,bill_types,total_amount,billing_period_start,billing_period_end,due_date,status)
    values(u,place,kind,array[kind],total/100.0,first_day,last_day,due,'issued') returning id into bid;
  -- Validate the engine's reviewed cents, including tie-breaking in tenant id order. Never fill in a missing allocation.
  with occupants as (
    select t.*,case when kind='internet' then first_day else greatest(t.move_in_date,first_day) end as lo,
      case when kind='internet' then last_day else least(t.move_out_date,last_day) end as hi
    from public.tenants t where t.landlord_id=u and t.property_id=place and t.move_in_date<=last_day and (t.move_out_date is null or t.move_out_date>=first_day)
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

-- Preview and confirmation use the same server-rendered single-recipient envelope.
-- The client cannot provide a recipient, line item or message body for dispatch.
create function public.workspace_statement(p jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid(); t public.tenants; place public.properties;
  m date:=(p->>'month'||'-01')::date; finish date:=(m+interval '1 month')::date;
  lines jsonb; details text; due numeric; envelope jsonb; sid uuid;
begin
  if u is null or (p->>'month') !~ '^[0-9]{4}-[0-9]{2}$' or m is null then raise exception 'Review month'; end if;
  select * into strict place from public.properties where landlord_id=u and id=(p->>'property')::uuid for update;
  select * into strict t from public.tenants where landlord_id=u and property_id=place.id and id=(p->>'tenant')::uuid for update;
  if t.email is null or t.email !~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$'
    then raise exception 'Check tenant email'; end if;
  perform 1 from public.bills where landlord_id=u and property_id=place.id and bill_type<>'rent'
    and billing_period_end>=m and billing_period_end<finish for update;
  perform 1 from public.bill_splits s join public.bills b on b.id=s.bill_id
    where s.landlord_id=u and b.landlord_id=u and b.property_id=place.id and b.bill_type<>'rent'
      and b.billing_period_end>=m and b.billing_period_end<finish for update of s;
  if exists(select from public.bills b where b.landlord_id=u and b.property_id=place.id and b.bill_type<>'rent'
    and b.billing_period_end>=m and b.billing_period_end<finish and (b.status='draft' or b.needs_reissue or
      (select sum(s.owed_amount-s.carried_over_amount) from public.bill_splits s where s.bill_id=b.id and s.landlord_id=u)
       is distinct from b.total_amount)) then raise exception 'Check allocation'; end if;
  with entries as (
    select s.id,s.bill_id,s.owed_amount,s.carried_over_amount,s.carried_forward_into_split_id,s.email_sent_at,
    case when s.status='paid' or s.carried_forward_into_split_id is not null then 0 else greatest(0,s.owed_amount-s.amount_paid) end balance,
    initcap(b.bill_type)||coalesce(' · '||i.supplier,'')||' · '||b.billing_period_start||' – '||b.billing_period_end as label,b.due_date
    from public.bill_splits s join public.bills b on b.id=s.bill_id left join public.workspace_imports i on i.id=b.id and i.landlord_id=u
    where s.tenant_id=t.id and s.landlord_id=u and b.landlord_id=u and b.property_id=place.id and b.bill_type<>'rent'
      and b.billing_period_end>=m and b.billing_period_end<finish
  )
  select jsonb_agg(to_jsonb(e) order by e.id), sum(balance),
    string_agg(label||chr(10)||'Your share $'||round(owed_amount-carried_over_amount,2)||
      case when carried_over_amount>0 then ' + $'||round(carried_over_amount,2)||' carried in' else '' end||
      case when carried_forward_into_split_id is not null then ' · Carried forward' when balance=0 then ' · Settled'
        else ' · $'||round(balance,2)||' remaining · '||coalesce('Due '||due_date,'No due date recorded') end,
      chr(10)||chr(10) order by id)
    into lines,due,details from entries e;
  if lines is null or due<=0 or exists(select from jsonb_array_elements(lines) x where x->>'email_sent_at' is not null)
    then raise exception 'No open charges or prior delivery'; end if;
  envelope:=jsonb_build_object('to',t.email,'subject',to_char(m,'FMMonth YYYY')||' utilities · '||place.name,
    'text',concat_ws(chr(10)||chr(10),'Hi '||t.name||',',place.address||' · '||t.room,details,
    'Remaining on this statement · $'||round(due,2)||' AUD','If you have already paid, please let me know so I can check my records.'),
    'lines',lines);
  if p->>'confirmed'='true' then
    if p->'review' is distinct from envelope then raise exception 'Statement changed'; end if;
    insert into public.workspace_statements(landlord_id,tenant_id,property_id,period,lines)
      values(u,t.id,place.id,m,lines) returning id into sid;
    update public.bills set locked_at=now() where landlord_id=u and locked_at is null and id in
      (select (v->>'bill_id')::uuid from jsonb_array_elements(lines) v);
    return envelope||jsonb_build_object('id',sid);
  end if;
  return envelope;
end $$;

create function public.workspace_accepted(p_id uuid,p_provider uuid) returns void
language plpgsql security definer set search_path='' as $$
declare s public.workspace_statements;
begin
  if p_provider is null then raise exception 'Provider receipt missing'; end if;
  update public.workspace_statements set accepted_at=now(),provider_id=p_provider
    where id=p_id and accepted_at is null returning * into s;
  if not found then return; end if;
  update public.bill_splits set email_sent_at=now() where landlord_id=s.landlord_id and tenant_id=s.tenant_id
    and id in (select (v->>'id')::uuid from jsonb_array_elements(s.lines) v);
  insert into public.bill_events(bill_id,event_type,actor_type,actor_id,payload)
    select (v->>'bill_id')::uuid,'sent','landlord',s.landlord_id,jsonb_build_object('statement_id',p_id,'split_id',v->>'id')
      from jsonb_array_elements(s.lines) v;
end $$;
revoke all on function public.workspace_accepted(uuid,uuid),public.workspace_tenancy(jsonb),public.workspace_issue(jsonb),public.workspace_statement(jsonb)
 from public,anon,authenticated,service_role;
grant execute on function public.workspace_tenancy(jsonb),public.workspace_issue(jsonb),public.workspace_statement(jsonb) to authenticated;
grant execute on function public.workspace_accepted(uuid,uuid) to service_role;
commit;
