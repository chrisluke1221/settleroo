import {PGlite} from '@electric-sql/pglite'
import fs from 'node:fs'
import {createHash,randomUUID} from 'node:crypto'
const digest=value=>createHash('sha256').update(value).digest('hex')
export async function start(){
  const db=new PGlite()
  const bridge=randomUUID()
  const dir=new URL('../supabase/migrations/',import.meta.url)
  const file=fs.readdirSync(dir).find(x=>x.endsWith('20261222090000_phase1_workspace.sql'))
  await db.exec(`create role authenticated; create role anon; create schema auth;
   create table auth.users (id uuid primary key,email text,raw_app_meta_data jsonb,email_confirmed_at timestamptz default now());
   create function auth.uid() returns uuid language sql stable as $$select current_setting('request.jwt.claim.sub',true)::uuid$$;
   grant usage on schema auth to authenticated;
   create schema private;
   create function private.assert_operator() returns void language plpgsql as $$
     begin if not exists(select from auth.users where id=auth.uid() and raw_app_meta_data->>'operator'='true') then raise insufficient_privilege; end if; end $$;`)
  await db.exec(fs.readFileSync(new URL(file,dir),'utf8'))
  const researchFile=fs.readdirSync(dir).find(x=>x.endsWith('20261226090000_beta_research.sql'))
  await db.exec(fs.readFileSync(new URL(researchFile,dir),'utf8'))
  await db.query('insert into settleroo_phase1.settings(bridge_hash) values ($1)',[digest(bridge)])
  const invite=async()=>{
    const code=digest(randomUUID()).slice(0,40)
    await db.query('insert into settleroo_phase1.invitations(digest) values ($1)',[digest(code)])
    return code
  }
  async function user(){
    const id=randomUUID()
    await db.query('insert into auth.users(id,email) values ($1,$2)',[id,id+'@example.invalid'])
    return id
  }
  async function rpc(uid,params,secret=bridge){
    return db.transaction(async tx=>{
      await tx.query('set local role authenticated')
      await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.headers',$2,true)",[uid,JSON.stringify({'x-settleroo-preview':secret})])
      if(params.research)return (await tx.query('select public.settleroo_beta_research($1,$2::jsonb) as result',[params.research,JSON.stringify(params.input||{})])).rows[0].result
      return (await tx.query('select public.settleroo_beta_store($1,$2,$3::jsonb,$4,$5) as result',
        [params.p_action,params.p_revision??null,params.p_state?JSON.stringify(params.p_state):null,params.p_lookup??null,params.p_invite??null])).rows[0].result
    })
  }
  function store(uid){
    return {research:(research,input)=>rpc(uid,{research,input}),load:key=>rpc(uid,{p_action:'load',p_lookup:key}),save:(key,revision,state)=>rpc(uid,{p_action:'save',p_lookup:key,p_revision:revision,p_state:state}),enrol:token=>rpc(uid,{p_action:'enrol',p_invite:token})}
  }
  return {db,bridge,rpc,store,user,invite}
}
