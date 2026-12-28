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
