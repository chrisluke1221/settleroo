// In-memory PostgreSQL only. Exercise the actual migration as two unrelated users.
import {PGlite} from '@electric-sql/pglite'
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto'
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist'
import {readFileSync,readdirSync} from 'node:fs'
import {issueRequest,changeRequest,remoteDraft} from './live.mjs'
import assert from 'node:assert/strict'
import {computeSplits,computeFlatSplitByHeadcount} from '../../src/lib/billSplit.js'
const dir=new URL('../../supabase/migrations/',import.meta.url)
const sql=key=>readFileSync(new URL(readdirSync(dir).find(n=>n.includes(key)),dir),'utf8')
const db=new PGlite({extensions:{pgcrypto,btree_gist}})
const rows=async(q,...params)=>(await db.query(q,params)).rows
const one=async(...args)=>(await rows(...args))[0]
const as=async id=>db.exec("reset role; set role authenticated; set request.jwt.claim.sub='"+id+"'")
const rpc=async(name,p)=>(await one('select workspace_'+name+'($1::jsonb) as result',JSON.stringify(p))).result
const uid=n=>String(n).repeat(8)+'-1111-4111-8111-111111111111'
const a=uid(1),b=uid(2),r=uid(3)
try{
await db.exec(`
 create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid stable language sql as $$select current_setting('request.jwt.claim.sub')::uuid$$;
 grant usage on schema auth to authenticated;
 insert into auth.users values ('${a}'),('${b}');`)
for(const k of ['2026071409','2026071410','2026071412','2026071509','202607160900','2026071709','2026071909','2026072712','2026072820']){
 let s=sql(k)
 if(k==='2026071509') s=s.split('-- P0-6:')[0]
 if(k==='2026072712') s=s.split('-- Landlord-recorded')[0]
 if(k==='2026072820') s=s.split('\n').slice(17,58).join('\n')
 await db.exec(s)
}
await db.exec(`
 alter table bills add column bill_types text[] default '{}',add column tenant_id uuid;
 grant select,insert,update on public.properties,public.tenants,public.bills,public.bill_splits,public.rent_rates,public.bill_events to authenticated;
 insert into properties(id,name,address,landlord_id) select id,'House','Example Street',id from auth.users;
 insert into tenants(id,name,email,room,move_in_date,property_id,landlord_id)
   select id,'Test','test@example.invalid','Room','2020-01-01',id,id from auth.users;
 insert into tenants(id,name,room,move_in_date,property_id,landlord_id) values ('${r}','Second','2','2020-01-16','${a}','${a}');
 insert into subscriptions(account_id,plan_id) values ('${a}','pro');
 insert into bills(id,property_id,landlord_id,bill_type,total_amount,billing_period_start,billing_period_end,due_date)
 values ('${a}','${a}','${a}','rent',600,'2020-02-01','2020-02-14','2020-02-14');
 insert into bill_splits(id,bill_id,tenant_id,tenant_name,room,landlord_id,number_of_occupants,occupancy_days,person_days,percentage,owed_amount,occupancy_start,occupancy_end)
 values ('${a}','${a}','${a}','Test','Room','${a}',1,14,14,100,600,'2020-02-01','2020-02-14');
 insert into rent_rates(landlord_id,tenant_id,amount_cents,frequency,effective_from) values ('${a}','${a}',30000,'weekly','2020-01-01');
`)
await db.exec("alter table auth.users add column email text, add column raw_user_meta_data jsonb")
await db.exec(sql('2026071413').split('insert into storage')[0])
for(const k of ['2026071510','2026073109','2026073110'])await db.exec(sql(k))
await db.exec(sql('2027010109'))
await db.exec(sql('2027010209'))
await db.exec(sql('2027010211'))
await as(a)
const version=(await one('select updated_at::text as v from properties')).v
const tenants=await rows('select id,room,name,move_in_date::text,number_of_occupants from tenants order by id')
const input={confirmed:true,property:a,version,kind:'gas',start:'2020-01-01',end:'2020-01-30',due:'2020-02-10',
  supplier:'Example',cents:9001,shares:computeSplits(tenants,'2020-01-01','2020-01-30',90.01)}
const tenancy={confirmed:true,tenant:a,version:(await one('select updated_at::text as v from tenants where id=$1',a)).v,
 rates:(await one('select jsonb_agg(jsonb_build_array(id,amount_cents,frequency,effective_from,effective_to)) rr from rent_rates')).rr}
const pay={...tenancy,action:'payment',split:a,day:'2020-02-15',owed:60000,paid:0,cents:20000}
const statement={property:a,tenant:a,month:'2020-01'}
await as(b)
for(const [name,p] of [['issue',input],['tenancy',pay],['statement',statement]])await assert.rejects(rpc(name,p))
await assert.rejects(rows('insert into utility_inboxes(property_id) values ($1)',b))
await assert.rejects(rows('select workspace_accepted($1,$1)',a))
await as(a)
await rows('insert into utility_inboxes(property_id) values ($1)',a)
await assert.rejects(rpc('issue',{...input,shares:input.shares.map(x=>({...x,owed_amount:1}))}))
assert.equal((await rows("select * from bills where bill_type='gas'")).length,0)
const route=await one('select address_key from utility_inboxes')
await db.exec('reset role;grant select on properties to service_role; set role service_role;')
assert.equal((await one('select * from resolve_utility_inbox($1)',route.address_key)).property_id,a)
const incoming=await one("insert into utility_drafts(property_id,message_id,summary,fingerprint) values ($1,$2,$3,'sample') returning *",a,r,
  JSON.stringify({provider:'Sumo',service:'gas',period:'2020-01-01 – 2020-01-30',amount:'90.01',flags:[]}))
await as(b)
assert.equal((await rows('select from utility_drafts')).length,0)
await as(a)
const item=remoteDraft(incoming)
await rpc('issue',issueRequest(item.form,item,{place:{updated_at:version},shares:input.shares,cents:input.cents,deadline:input.due}))
assert.equal((await one('select state from utility_drafts')).state,'claimed')
await assert.rejects(rpc('issue',input))
await rpc('issue',{...input,kind:'internet',shares:computeFlatSplitByHeadcount(tenants,input.start,input.end,90.01)})
const review=await rpc('statement',statement)
assert.equal(review.lines.length,2)
assert.ok(!review.text.includes('Second'))
await assert.rejects(rpc('statement',{...statement,confirmed:true,review:{...review,to:'other@example.invalid'}}))
const sent=await rpc('statement',{...statement,confirmed:true,review})
await assert.rejects(rpc('statement',{...statement,confirmed:true,review}))
await db.exec('reset role;set role service_role;')
for(let i=0;i<2;i++) await rows('select workspace_accepted($1,$2)',sent.id,r)
await as(a)
assert.equal((await rows("select from bill_events where event_type='sent'")).length,2)
await rpc('tenancy',changeRequest({id:a,updated_at:tenancy.version},'payment',{split:{id:a},owed:60000,remaining:60000},{day:pay.day},pay.cents))
await assert.rejects(rpc('tenancy',pay))
await assert.rejects(rpc('tenancy',{...pay,paid:20000,cents:40001}))
await rpc('tenancy',{...pay,paid:20000,cents:40000})
assert.equal((await one('select status from bill_splits where id=$1',a)).status,'paid')
// Test a utility report as an unauthenticated tenant, then reconcile as its owner.
const gas=await one("select s.*, round(s.owed_amount*100)::int as cents from bill_splits s join bills x on x.id=s.bill_id where x.bill_type='gas' and s.tenant_id=$1",a)
const token=gas.access_token
const billView=async key=>rows("select public.get_tenant_payment_bill($1) as item",key)
const report=async (key=token,cents=gas.cents)=>one("select public.report_bill_payment($1,$2)::text as stamp",key,cents)
const asGuest=()=>db.exec('reset role; set role anon')
const state=()=>one("select amount_paid::float as paid,paid_at,status,payment_reported_at::text as stamp from bill_splits where id=$1",gas.id)
const old=await state()
await asGuest()
assert.equal((await billView(token))[0].item.payment_reported_at,null)
await assert.rejects(rows("select public.mark_bill_split_paid($1)",token))
await assert.rejects(report(token,gas.cents+1))
await as(a)
await rows("update bill_splits set expires_at=now() where id=$1",gas.id)
await asGuest()
assert.equal((await billView(token)).length,0)
await assert.rejects(report())
await as(a)
assert.deepEqual(await state(),old)
const renew=()=>one('select public.revoke_bill_split_token($1) as active',gas.id)
await asGuest()
await assert.rejects(renew())
await as(b)
await assert.rejects(renew())
await as(a)
const {active}=await renew()
assert.notEqual(active,token)
await asGuest()
assert.equal((await billView(token)).length,0)
await assert.rejects(report())
const {stamp}=await report(active)
assert.deepEqual(await report(active),{stamp})
assert.ok((await billView(active))[0].item.payment_reported_at)
const req=changeRequest({id:a,updated_at:tenancy.version,property_id:a},'payment',
  {split:{id:gas.id,payment_reported_at:stamp},owed:gas.cents,remaining:gas.cents},{day:'2020-02-09'},100)
const reviewPayment=p=>rpc('review_report',p)
await assert.rejects(reviewPayment(req))
await as(b)
await assert.rejects(reviewPayment(req))
await as(a)
assert.deepEqual(await state(),{...old,stamp})
assert.equal((await rows("select from bill_events where event_type='claimed_paid'")).length,1)
await assert.rejects(rows("update bill_splits set status='paid' where id=$1",gas.id))
for(const patch of [{confirmed:false},{paid:1},{cents:gas.cents+1},{day:'2099-01-01'},{reported:null},{version:null}])
  await assert.rejects(reviewPayment({...req,...patch}))
await reviewPayment({...req,action:'dismiss'})
assert.deepEqual(await state(),old)
await asGuest()
const second=await report(active)
await as(a)
await assert.rejects(reviewPayment(req))
await reviewPayment({...req,reported:second.stamp})
assert.deepEqual(await state(),{...old,paid:1})
await assert.rejects(reviewPayment({...req,reported:second.stamp}))
await asGuest()
await assert.rejects(report(active))
const third=await report(active,gas.cents-100)
await as(a)
await reviewPayment({...req,reported:third.stamp,paid:100,cents:gas.cents-100})
assert.equal((await state()).status,'paid')
assert.equal((await state()).paid,gas.cents/100)
assert.equal((await state()).stamp,null)
assert.equal((await rows("select from bill_events where bill_id=$1 and event_type in ('claimed_paid','payment_report_dismissed','partial_payment_recorded','confirmed')",gas.bill_id)).length,6)
await asGuest()
await assert.rejects(report(active,gas.cents))
await as(a)
console.log('PASS expired, rotated and retired links, tenant reports, retries, account isolation, review, dismissal, partial and full receipts')
const schedule={...tenancy,action:'schedule',day:'2099-01-01',frequency:'monthly',cents:32500}
await rpc('tenancy',schedule)
await assert.rejects(rpc('tenancy',schedule))
assert.equal((await one("select effective_to::text as d from rent_rates where frequency='weekly'")).d,'2098-12-31')
await assert.rejects(rpc('tenancy',{...tenancy,action:'move-out',day:'2020-02-10'}))
const v=(await one('select updated_at::text v from tenants where id=$1',r)).v
await rpc('tenancy',{confirmed:true,tenant:r,version:v,rates:[],action:'move-out',day:'2020-02-10'})
assert.equal((await one('select status from tenants where id=$1',r)).status,'former')
await as(b)
for(const name of ['utility_inboxes','workspace_imports','workspace_statements'])assert.equal((await rows('select * from '+name)).length,0)
// A future utility must still work after a confirmed undated closure.
const close={confirmed:true,settled:true,tenant:a,property:a,version:tenancy.version}
await assert.rejects(rpc('close_settled',close))
await as(a)
await assert.rejects(rpc('close_settled',close),/open or incomplete/)
await rows("update bill_splits set status='paid',amount_paid=owed_amount where tenant_id=$1",a)
for(const patch of [{confirmed:false},{settled:false},{settled:'true'},{property:b},{version:'2020-01-01'},{tenant:r,version:v}])
  await assert.rejects(rpc('close_settled',{...close,...patch}))
await rows("update bills set needs_reissue=true where id=$1",a)
await assert.rejects(rpc('close_settled',close),/open or incomplete/)
await rows("update bills set needs_reissue=false where id=$1",a)
const before=await rows('select * from bill_splits order by id')
const rates=await rows('select * from rent_rates order by id')
assert.equal(await rpc('close_settled',close),a)
await assert.rejects(rpc('close_settled',close))
assert.deepEqual(await rows('select * from bill_splits order by id'),before)
assert.deepEqual(await rows('select * from rent_rates order by id'),rates)
assert.deepEqual(await one('select status, move_out_date, closed_without_date_at is not null as marked from tenants where id=$1',a),
  {status:'former',move_out_date:null,marked:true})
const later={...input,start:'2020-02-01',end:'2020-02-08',due:'2020-02-20'}
await assert.rejects(rpc('issue',later),/Review occupants/)
later.shares=computeSplits(tenants.filter(x=>x.id===r),later.start,later.end,90.01)
const bill=await rpc('issue',later)
assert.deepEqual(await rows('select tenant_id,owed_amount::text from bill_splits where bill_id=$1',bill),[{tenant_id:r,owed_amount:'90.01'}])
await rows("update tenants set closed_without_date_at=null where id=$1",a)
await assert.rejects(rpc('issue',{...later,kind:'water'}),/Missing move-out date/)
console.log('PASS confirmed zero balance only, owner check, stale reviews, no history changes, new roster and legacy guard')
console.log('PASS two owners, entitlements, atomic shares, tenant statements, audit, retries, receipts, schedule and move-out')
} catch(e){ console.error(e.message,e.position,e.where,e.stack?.split('\n').slice(-3));process.exitCode=1 } finally{await db.close()}
