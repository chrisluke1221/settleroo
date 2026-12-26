-- Private beta only. No direct client grants, shared dashboard tables or tracking scripts.
begin;
create table settleroo_phase1.founder (
  singleton boolean primary key default true check (singleton),
  uid uuid not null references auth.users(id) on delete cascade
);
create table settleroo_phase1.responses (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references settleroo_phase1.workspaces(owner_id) on delete cascade,
  topic text not null check(topic in ('welcome','setup','import','statement','return','general')),
  stage text not null check(stage in ('welcome','home','residents','bill','review','statement','account','overview')),
  rating smallint check(rating between 1 and 5),
  answer text check(length(answer)<=80),
  message text not null check(length(message)<=700),
  created timestamptz not null default now(),
  reviewed boolean not null default false,
  check(rating is not null or answer is not null or length(trim(message))>0)
);
create index response_author on settleroo_phase1.responses(author, created desc);
create table settleroo_phase1.research_choices (
  author uuid primary key references settleroo_phase1.workspaces(owner_id) on delete cascade,
  consent_at timestamptz, email_at_consent text, consent_version text,
  dismissed text[] not null default '{}',
  check ((consent_at is null)=(email_at_consent is null))
);
alter table settleroo_phase1.founder enable row level security;
alter table settleroo_phase1.responses enable row level security;
alter table settleroo_phase1.research_choices enable row level security;
revoke all on settleroo_phase1.founder,settleroo_phase1.responses,settleroo_phase1.research_choices from public,anon,authenticated;

-- Remove feedback and contact permission in the same transaction as a workspace deletion.
create function settleroo_phase1.clear_research() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from settleroo_phase1.responses where author=new.owner_id;
  delete from settleroo_phase1.research_choices where author=new.owner_id;
  return new;
end $$;
revoke all on function settleroo_phase1.clear_research() from public,anon,authenticated;
create trigger clear_research after update on settleroo_phase1.workspaces
  for each row when (new.snapshot is null or new.revoked)
  execute function settleroo_phase1.clear_research();

create function public.settleroo_beta_research(p_action text,p_input jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=auth.uid();
  gate text:=current_setting('request.headers',true)::jsonb->>'x-settleroo-preview';
  contact text;
  boss boolean;
  result jsonb;
  topic_name text:=p_input->>'topic';
begin
  if actor is null or gate is null or not exists(
    select 1 from settleroo_phase1.settings where bridge_hash=encode(sha256(convert_to(gate,'UTF8')),'hex')
  ) then raise insufficient_privilege; end if;
  select email into contact from auth.users where id=actor and email_confirmed_at is not null;
  if contact is null then raise insufficient_privilege; end if;
  boss:=exists(select 1 from settleroo_phase1.founder f join auth.users u on u.id=f.uid
    where f.uid=actor and u.raw_app_meta_data->>'operator'='true');
  if p_action in ('dashboard','review') then
    if not boss then raise insufficient_privilege; end if;
    perform private.assert_operator();
    if p_action='review' then
      update settleroo_phase1.responses set reviewed=(p_input->>'reviewed')::boolean
      where id=(p_input->>'id')::uuid;
    end if;
    with owners as (
      select owner_id,snapshot from settleroo_phase1.workspaces where not revoked
    ), progress as (
      select owner_id,snapshot is not null as joined,
        exists(select from jsonb_array_elements(snapshot->'homes') h) as home,
        exists(select from jsonb_array_elements(snapshot->'homes') h where h->>'mode'='share' and jsonb_array_length(h->'people')>0) as residents,
        exists(select from jsonb_array_elements(snapshot->'homes') h where h->>'mode'='share' and jsonb_array_length(h->'people')>0 and jsonb_array_length(h->'bills')>0) as bills,
        exists(select from jsonb_array_elements(snapshot->'homes') h where jsonb_array_length(h->'statements')>0) as statements,
        exists(select from jsonb_array_elements(snapshot->'homes') h, jsonb_array_elements(h->'statements') s where jsonb_array_length(s->'receipts')>0) as receipt
      from owners
    ), entries as (
      select r.id,r.topic,r.stage,r.rating,r.answer,r.message,r.created,r.reviewed
      from settleroo_phase1.responses r join owners o on o.owner_id=r.author
    )
    select jsonb_build_object(
      'counts',(select jsonb_build_array(count(*), count(*) filter(where joined),count(*) filter(where home),
      count(*) filter(where residents),count(*) filter(where bills),count(*) filter(where statements),count(*) filter(where receipt)) from progress),
      'entries',coalesce((select jsonb_agg(to_jsonb(t) order by created desc) from (select * from entries order by created desc limit 300) t),'[]'::jsonb),
      'total',(select count(*) from entries),
      'volunteers',coalesce((select jsonb_agg(jsonb_build_object('email',c.email_at_consent,'since',c.consent_at) order by c.consent_at desc)
       from settleroo_phase1.research_choices c join owners o on o.owner_id=c.author join auth.users u on u.id=c.author
       where c.email_at_consent=u.email and u.email_confirmed_at is not null),'[]'::jsonb)
    ) into result;
    return result;
  end if;
  perform 1 from settleroo_phase1.workspaces where owner_id=actor and not revoked for update;
  if not found then
    if p_action='status' then return jsonb_build_object('founder',boss,'enrolled',false); end if;
    raise insufficient_privilege;
  end if;
  if p_action in ('submit','skip','optin','withdraw') then
    insert into settleroo_phase1.research_choices(author) values(actor) on conflict do nothing;
    if p_action='submit' then
      if (select count(*) from settleroo_phase1.responses where author=actor and created>now()-interval '1 day')>=20 then
        return jsonb_build_object('limited',true);
      end if;
      insert into settleroo_phase1.responses(author,topic,stage,rating,answer,message)
        values(actor,topic_name,p_input->>'stage',(p_input->>'rating')::smallint,p_input->>'answer',p_input->>'message');
    end if;
    if p_action in ('submit','skip') and topic_name in ('welcome','setup','import','statement','return') then
      update settleroo_phase1.research_choices set dismissed=array_append(dismissed,topic_name)
       where author=actor and not topic_name=any(dismissed);
    end if;
    if p_action in ('submit','optin') and p_input->'consent'='true'::jsonb then
      update settleroo_phase1.research_choices set consent_at=now(),email_at_consent=contact,consent_version='interview-v1' where author=actor;
    elsif p_action='withdraw' then
      update settleroo_phase1.research_choices set consent_at=null,email_at_consent=null,consent_version=null where author=actor;
    end if;
  elsif p_action<>'status' then raise invalid_parameter_value; end if;
  select jsonb_build_object('founder',boss,'enrolled',true,'dismissed',coalesce(c.dismissed,'{}'::text[]),
    'consented',coalesce(c.email_at_consent=contact,false))
  into result from (select actor as uid) x left join settleroo_phase1.research_choices c on c.author=x.uid;
  return result;
end $$;
revoke all on function public.settleroo_beta_research(text,jsonb) from public,anon,authenticated;
grant execute on function public.settleroo_beta_research(text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
