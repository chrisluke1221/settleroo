import test from 'node:test'
import assert from 'node:assert/strict'
import {portfolio,summary,local} from './model.mjs'
import {readPortfolio} from './data.mjs'
import {sample} from './examples.mjs'
const run=(source=sample())=>portfolio(source,'2026-12-28')
test('partial, overdue, future, undated, former, paid and no charges',()=>{
 const {rows,people}=run()
 assert.deepEqual(summary(rows),{outstanding:67000,overdue:9000,undated:2000,latest:'2026-12-05',status:'Overdue'})
 const status=Object.fromEntries(people.map(p=>[p.id,p.status]))
 assert.deepEqual(status,{Alex:'Overdue',Sam:'Paid up',Kit:'Upcoming',Jo:'No due date',Lee:'No charges'})
 assert.equal(people[0].outstanding,39000)
 assert.equal(people[0].history.open,1)
 assert.equal(people[0].history.checked.length,3)
 assert.deepEqual(people[0].history.late,['2026-10-07','2026-08-07'])
})
test('Melbourne, today, distinct deadlines and backfills',()=>{
 assert.equal(local('2026-12-05T13:01Z'),'2026-12-06')
 const s=sample()
 assert.equal(summary(portfolio(s,'2026-12-05').rows).overdue,0)
 const paid=s.bill_splits.filter(r=>r.tenant_id==='Sam')
 paid[0].paid_at=paid[1].paid_at='2026-12-06T13:01Z'
 const history=()=>run(s).people.find(t=>t.id==='Sam').history
 assert.deepEqual(history().late,['2026-12-05'])
 paid[2].created_at='2026-12-07T01:00Z'
 assert.equal(history().late.length,0)
 assert.equal(history().excluded,1)
})
test('rollover is counted once and draft charges are ignored',()=>{
 const s=sample(),src=s.bill_splits[0],dest=s.bill_splits[2]
 src.carried_forward_into_split_id=dest.id
 dest.carried_over_amount=20
 dest.owed_amount+=20
 assert.equal(summary(run(s).rows).outstanding,67000)
 assert.ok(run(s).properties.every(p=>p.warnings.length===0))
 s.bills[2].status='draft'
 assert.equal(summary(run(s).rows).outstanding,64000)
})
test('flag unallocated bills and refuse broken associations',()=>{
 const s=sample()
 s.bill_splits.pop()
 assert.equal(run(s).properties[1].warnings.length,1)
 s.bill_splits[0].tenant_id='Kit'
 assert.throws(()=>run(s),/Incomplete ledger/)
})
const read=(id,fetch)=>readPortfolio({user:{id},access_token:'token'},'https://example.invalid','key',undefined,fetch)
const response=(batch,n)=>Response.json(batch,{headers:{'Content-Range':'*/'+n}})
test('GET, narrow fields, page and owner isolation for two sessions',async()=>{
 for(const id of ['one','two']){
 const result=await read(id,(href,init)=>{
   const q=new URL(href).searchParams
   assert.equal(q.get('landlord_id'),'eq.'+id)
   assert.doesNotMatch(q.get('select'),/\*|access_token|phone|email/)
   assert.equal(init.method,'GET')
   assert.equal(init.cache,'no-store')
   return response([{id:'a'+q.get('offset'),landlord_id:id}],2)
 })
 assert.equal(result.tenants.length,2)
 assert.ok(Object.values(result).flat().every(r=>r.landlord_id===id))
 }
})
test('incomplete pages, duplicate rows and wrong account fail closed',async()=>{
 await assert.rejects(read('one',()=>response([{id:'a',landlord_id:'two'}],1)))
 await assert.rejects(read('one',()=>response([],2)))
 await assert.rejects(read('one',()=>response([{id:'a',landlord_id:'one'}],2)))
 await assert.rejects(read('one',()=>Response.json([])))
})

import {correction,persist,message} from './actions.mjs'

test('draft for one resident only, overdue only, partial payment and grouping',()=>{
 const {people,asOf}=run()
 const alex=people.find(t=>t.id==='Alex'),sam=people.find(t=>t.id==='Sam')
 const reminder=message(alex,asOf)
 assert.equal(reminder.total,'$90.00')
 assert.equal(reminder.count,3)
 assert.match(reminder.body,/40.00 paid/)
 assert.doesNotMatch(reminder.body,/Rent|300.00|Sam|Room 2/)
 const statement=message(alex,asOf,'2026-11')
 assert.equal(statement.count,3)
 assert.match(statement.subject,/November 2026/)
 assert.match(statement.body,/Electricity[\s\S]+Gas[\s\S]+Internet/)
 assert.equal(message(sam,asOf),null)
 assert.equal(message(sam,asOf,'2026-11').total,'$0.00')
 assert.equal(message(people.find(t=>t.id==='Jo'),asOf),null)
 alex.rows.find(r=>r.overdue).bill.warning=true
 assert.equal(message(alex,asOf).blocked,true)
 assert.equal(message(alex,asOf,'2026-11').blocked,true)
})

const row={id:'home',name:'Home',address:'Example',landlord_id:'one',updated_at:'2026-12-01T04:00:00Z'}
const session=id=>({user:{id},access_token:'test'})
const save=(owner,values,service)=>persist(session(owner),'https://example.invalid','public','properties',row,values,service)

test('only reviewed display fields can change, owner and version required',async()=>{
 let requests=0
 const service=(href,opts)=>{
   requests++
   const url=new URL(href)
   assert.equal(url.pathname,'/rest/v1/properties')
   assert.equal(url.searchParams.get('landlord_id'),'eq.one')
   assert.equal(url.searchParams.get('id'),'eq.home')
   assert.equal(url.searchParams.get('updated_at'),'eq.'+row.updated_at)
   assert.equal(opts.method,'PATCH')
   assert.deepEqual(JSON.parse(opts.body),{name:'New'})
   return Response.json([{...row,name:'New',updated_at:'2026-12-30T04:00:00Z'}])
 }
 for(const patch of [{name:' '},{name:'Home'},{name:'<a>'},{room:'R1'},{landlord_id:'two'},{total_amount:1}])
   await assert.rejects(save('one',patch,service))
 await assert.rejects(save('two',{name:'New'},service))
 assert.throws(()=>correction('bills',row,{name:'Other'}))
 assert.throws(()=>correction('tenants',row,{move_in_date:'2026-01-01'}))
 assert.deepEqual(correction('tenants',row,{room:' Room 1 '}),{room:'Room 1'})
 assert.equal(requests,0)
 assert.equal((await save('one',{name:' New ',address:'Example'},service)).name,'New')
 assert.equal(requests,1)
 for(const result of [[],[{...row,name:'New',landlord_id:'two'}],[row,row],[row]])
   await assert.rejects(save('one',{name:'New'},()=>Response.json(result)))
})

import {receipt,periods,changeRate,departure,currentRate,firstOpenDate} from './tenancy.mjs'
test('two identical rent balances, full & partial receipts settle the selected period only',()=>{
 const s=sample()
 const b=s.bills.find(b=>b.due_date==='2026-12-31')
 const r=s.bill_splits.find(r=>r.bill_id===b.id)
 r.owed_amount=b.total_amount=600
 Object.assign(b,{billing_period_start:'2026-12-22',billing_period_end:'2027-01-04',due_date:'2027-01-04'})
 s.bills.push({...b,id:'old',billing_period_start:'2026-12-08',billing_period_end:'2026-12-21',due_date:'2026-12-21'})
 const old={...r,bill_id:'old',id:'old-share',created_at:'2026-12-08T02:00Z'}
 s.bill_splits.push(old)
 const person=()=>run(s).people.find(p=>p.id==='Kit')
 const owed=()=>person().rows.find(x=>x.split.id==='old-share')
 assert.equal(person().outstanding,120000)
 assert.throws(()=>receipt(owed(),'601','2026-12-21','2026-12-28'))
 assert.throws(()=>receipt(owed(),'600','2027-01-01','2026-12-28'))
 Object.assign(old,receipt(owed(),'200','2026-12-20','2026-12-28'))
 assert.equal(person().overdue,40000)
 Object.assign(old,receipt(owed(),'400','2026-12-21','2026-12-28'))
 assert.equal(person().overdue,0)
 assert.equal(person().outstanding,60000)
 assert.equal(owed().paid,'2026-12-21')
 assert.equal(person().history.late.length,0)
 assert.throws(()=>receipt(owed(),'400','2026-12-21','2026-12-28'))
})
test('monthly change starts after issued periods, handles a short first month, then leap February',()=>{
 const t=run().people.find(p=>p.id==='Kit')
 const day='2026-12-28'
 assert.equal(firstOpenDate(t,day),day)
 const form={frequency:'monthly',amount:'350',from:'2028-01-29'}
 const rates=changeRate(t,day,form)
 assert.equal(currentRate({...t,rates},day).frequency,'fortnightly')
 assert.equal(rates[0].effective_to,'2028-01-28')
 assert.deepEqual(periods(rates,form.from).map(p=>p.totalCents),[15000,145000,155000])
 assert.throws(()=>changeRate(t,day,{...form,from:'2026-12-20'}))
 assert.throws(()=>changeRate({...t,rates},day,form))
 assert.equal(periods(rates,'2028-01-29','2028-01-30')[0].totalCents,10000)
})
test('moving out preserves prior charges and flags rent after departure',()=>{
 const t=run().people.find(p=>p.id==='Kit')
 const {affected,rates}=departure(t,'2026-12-25','2026-12-28')
 assert.equal(affected.length,1)
 assert.equal(rates[0].effective_to,'2026-12-25')
 assert.equal(t.rows[0].remaining,26000)
 assert.throws(()=>departure(t,'2026-12-31','2026-12-28'))
 assert.throws(()=>departure(t,'2025-12-31','2026-12-28'))
})

test('former status survives the separate payment status summary on the move-out day',()=>{
  const s=sample()
  s.tenants[0].status='former'
  s.tenants[0].move_out_date='2026-12-28'
  const t=run(s).people.find(t=>t.id==='Alex')
  assert.equal(t.tenancyStatus,'former')
  assert.equal(t.status,'Overdue')
})

import {closureBlock} from './tenancy.mjs'
test('only a settled tenancy with no known end can close undated',()=>{
  const s=sample(),day='2026-12-28'
  const blocked=id=>closureBlock(run(s).people.find(p=>p.id===id),day)
  assert.equal(blocked('Sam'),'')
  assert.equal(blocked('Lee'),'')
  assert.match(blocked('Alex'),/390.00/)
  assert.match(blocked('Kit'),/260.00/)
  assert.match(blocked('Jo'),/dates/)
  s.bills[0].needs_reissue=true
  assert.match(blocked('Sam'),/flagged/)
  s.bills[0].needs_reissue=false
  s.bills[0].status='draft'
  assert.match(blocked('Sam'),/draft/)
  s.tenants[1].move_out_date='2027-01-10'
  assert.match(blocked('Sam'),/dates/)
})
