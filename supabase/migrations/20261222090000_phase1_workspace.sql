-- Only for the isolated, fictional Settleroo preview. No existing table is altered.
begin;
create schema settleroo_phase1;
revoke all on schema settleroo_phase1 from public, anon, authenticated;
create table settleroo_phase1.settings (
  singleton boolean primary key default true check (singleton),
  bridge_hash text not null check(length(bridge_hash)=64)
);
create table settleroo_phase1.invitations (
  digest text primary key check(length(digest)=64),
  expires_at timestamptz not null default now()+interval '14 days'
);
create table settleroo_phase1.workspaces (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null default 0 check (revision>=0),
  snapshot jsonb,
  previous_snapshot jsonb,
  updated_at timestamptz not null default now(),
  revoked boolean not null default false,
  check(snapshot is null or (jsonb_typeof(snapshot)='object' and octet_length(snapshot::text)<=950000))
);
create unique index phase1_lookup on settleroo_phase1.workspaces((snapshot->>'key'));
revoke all on all tables in schema settleroo_phase1 from public, anon, authenticated;
alter table settleroo_phase1.settings enable row level security;
alter table settleroo_phase1.invitations enable row level security;
alter table settleroo_phase1.workspaces enable row level security;
create policy phase1_owner on settleroo_phase1.workspaces
  for all to authenticated using (owner_id=(select auth.uid()) and not revoked)
  with check (owner_id=(select auth.uid()) and not revoked);

-- Only the preview function sends the dedicated bridge header. Browser JWTs alone have no access.
-- p_lookup is supplied only by the private resident handler, never a request-provided owner ID.
create function public.settleroo_beta_store(p_action text, p_revision integer default null,
  p_state jsonb default null, p_lookup text default null, p_invite text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  caller uuid := auth.uid();
  gate text := current_setting('request.headers', true)::jsonb->>'x-settleroo-preview';
  record_owner uuid;
  result jsonb;
begin
  if caller is null or gate is null or not exists (
    select 1 from settleroo_phase1.settings where bridge_hash=encode(sha256(convert_to(gate,'UTF8')),'hex')
  ) then raise insufficient_privilege; end if;
  if p_action='enrol' then
    if p_lookup is not null or exists (select 1 from settleroo_phase1.workspaces where owner_id=caller) then return 'false'; end if;
    delete from settleroo_phase1.invitations where expires_at>now()
      and digest=encode(sha256(convert_to(p_invite,'UTF8')),'hex');
    if not found then return 'false'; end if;
    insert into settleroo_phase1.workspaces(owner_id) values(caller);
    return 'true';
  end if;
  if p_lookup is null then record_owner:=caller;
  else
    select owner_id into record_owner from settleroo_phase1.workspaces where snapshot->>'key'=p_lookup and not revoked;
    if record_owner is null then return null; end if;
  end if;
  if p_action='load' then
    select jsonb_build_object('revision',revision,'snapshot',snapshot) into result
      from settleroo_phase1.workspaces where owner_id=record_owner and not revoked;
    return result;
  elsif p_action='save' then
    if p_lookup is not null and (p_state->>'key') is distinct from p_lookup then raise insufficient_privilege; end if;
    update settleroo_phase1.workspaces set previous_snapshot=case when p_state is null then null else snapshot end,
      snapshot=p_state,revision=revision+1,updated_at=now()
      where owner_id=record_owner and not revoked and revision=p_revision
        and (p_lookup is null or snapshot->>'key'=p_lookup);
    return to_jsonb(found);
  end if;
  raise invalid_parameter_value;
end $$;
revoke all on function public.settleroo_beta_store(text,integer,jsonb,text,text) from public, anon, authenticated;
grant execute on function public.settleroo_beta_store(text,integer,jsonb,text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
