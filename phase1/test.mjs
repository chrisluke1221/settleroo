import {createHash} from 'node:crypto'
import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {start} from './database-test.mjs'
import {api} from './service.mjs'
import {handle} from './functions/accounts.mjs'
import {day,id,preview,examples,upcoming,monthlyCents} from './scripts/design/ledger.mjs'
import {plusDays} from './scripts/design/local/cycles.mjs'
const {db,store,rpc,user:makeUser,invite,bridge}=await start()
after(()=>db.close())
const base='https://beta.invalid'
const ids={reader:await makeUser(),another:await makeUser(),x:await makeUser()}
const call=(user,a,origin=base)=>api(new Request(base+(a?.token?'/api/resident':'/api/workspace'),{method:a?'POST':'GET',headers:{origin,'content-type':'application/json'},body:JSON.stringify(a)}),store(ids[user]||user),ids[user]||user)
const post=async(user,data,status=200)=>{
 const r=await call(user,data),json=await r.json()
 assert.equal(r.status,status,JSON.stringify(json).slice(0,200));return json
}
const today=day(),due=plusDays(today,10)
const bills=examples.map(e=>({...e,amount:(e.amount/100).toFixed(2),periodStart:plusDays(today,-29),periodEnd:today,months:1,directDebitDate:due,sample:true}))
async function setup(mode='share'){
 const user=await makeUser()
 await post(user,{action:'enrol',invite:await invite()})
 let revision=0,home
 const request=async(action,fields={},status=200)=>{
  const r=await post(user,{action,revision,home,...fields},status)
  if(status===200)revision=r.revision
  return r
 }
 const value={name:'Bay House',address:'1 Sample Road',lead:0,mode,payee:'Sample',payid:'sample@example.invalid',
  people:['Alex','Sam'].map((name,i)=>({name,room:'Room '+i,id:id(),move_in_date:plusDays(today,i?-14:-29),number_of_occupants:1}))}
 await request('join',{name:'Practice',agree:true})
 const result=await request('home',{value});home=result.home
 const h=result.state.homes[0]
 const add=()=>request('add',{checked:true,items:bills})
 const issue={checked:true,due,totals:h.people.map((p,i)=>[p.id,i?8000:13000])}
 return {request,user,home,h,add,issue,value}
}
test('gateway identity, same origin and explicit enrolment required',async()=>{
 assert.equal((await call(null)).status,401)
 assert.equal((await call('x',{},'https://other.invalid')).status,403)
 await post('x',{revision:0,action:'join',name:'Demo'},403)
 assert.equal((await post('x')).invite,true)
})
test('operators have independent workspaces and a stale revision cannot overwrite records',async()=>{
 const a=await setup(),b=await setup()
 await b.request('add',{checked:true,home:a.home,items:bills},422)
 await a.add()
 await post(a.user,{revision:2,action:'add',home:a.home,items:bills,owner:b.user},409)
 assert.equal((await post(b.user)).state.homes[0].bills.length,0)
})
test('no duplicate, conflicting amount, unchecked approval or partial batch writes',async()=>{
 const a=await setup()
 await a.request('add',{checked:true,items:[bills[0],bills[0]]},422)
 await a.request('add',{checked:true,items:[{...bills[0],amount:'120'}]},422)
 await a.request('add',{checked:false,items:bills},422)
 assert.equal((await post(a.user)).state.homes[0].bills.length,0)
 const h=(await a.add()).state.homes[0]
 assert.equal(upcoming(h).length,3)
 assert.deepEqual(preview(h,due).map(s=>s.total),[13000,8000])
 await a.request('issue',{...a.issue,totals:[]},422)
 await a.request('issue',{...a.issue,checked:false},422)
 await a.request('issue',a.issue)
 await a.request('issue',a.issue,422)
 await a.request('remove',{bill:h.bills[0].id},422)
})
test('expenses cannot be issued',async()=>{
 const x=await setup('expense');await x.add();await x.request('issue',x.issue,422)
})
test('one cent cannot be silently assigned to only one of two residents',async()=>{
 const x=await setup()
 await x.request('add',{checked:true,items:[{...bills[0],sample:false,amount:'0.01'}]})
 await x.request('issue',x.issue,422)
})
test('resident link claims isolate statements, survive refresh, block second users and support revocation',async()=>{
 const x=await setup();await x.add()
 const state=(await x.request('issue',x.issue)).state
 const ref=state.homes[0].statements.find(s=>s.name==='Alex').ref
 const link=await x.request('link',{ref}),token=link.token
 assert(!JSON.stringify(link.state).includes(token.split('.')[1]))
 assert.deepEqual(await post('reader',{action:'read',token}),{claim:true})
 const view=await post('reader',{action:'claim',token})
 assert.equal(view.statement.name,'Alex')
 assert(!JSON.stringify(view).includes('"Sam"'))
 assert(!view.statement.grant)
 await post('another',{action:'claim',token},404)
 await post('reader',{action:'receipt',token},404)
 const read=await post('reader',{action:'report',paid:0,token})
 assert.equal(read.statement.paid,0)
 assert(read.statement.reported)
 await post('reader',{action:'report',paid:0,token},422)
 const latest=await post(x.user)
 await x.request('revoke',{ref,revision:latest.revision})
 await post('reader',{action:'read',token},404)
})
test('receipt limits, history, immutable snapshots and workspace removal',async()=>{
 const x=await setup();await x.add()
 const state=(await x.request('issue',x.issue)).state
 const ref=state.homes[0].statements.find(s=>s.name==='Alex').ref
 const {token}=await x.request('link',{ref})
 await x.request('receipt',{ref,checked:true,amount:'131'},422)
 await x.request('receipt',{ref,checked:false,amount:'100'},422)
 await x.request('receipt',{ref,checked:true,amount:'100'})
 const after=await x.request('home',{value:{...x.value,payid:'different@example.invalid'}})
 const s=after.state.homes[0].statements.find(s=>s.ref===ref)
 assert.equal(s.total-s.paid,3000);assert.equal(s.payid,'sample@example.invalid')
 assert.equal(s.receipts.length,1)
 await x.request('receipt',{ref,checked:true,amount:'100'},422)
 await x.request('receipt',{ref,checked:true,amount:'30'})
 await x.request('erase',{confirm:'DELETE'})
 await post('reader',{action:'claim',token},404)
 assert.equal((await post(x.user)).state,null)
})
test('link rotation, expiry, and separation of transfer reporting from manager receipt',async()=>{
 const x=await setup();await x.add()
 const {ref}=(await x.request('issue',x.issue)).state.homes[0].statements[0]
 await x.request('report',{ref},422)
 const first=await x.request('link',{ref}),second=await x.request('link',{ref})
 await post('reader',{token:first.token,action:'read'},404)
 const real=Date.now
 try{Date.now=()=>real()+8*86400000;await post('reader',{token:second.token,action:'read'},404)}
 finally{Date.now=real}
})
test('later cycles accept reviewed files once, retain issued amounts and preserve schedule estimates',async()=>{
 const x=await setup();await x.add()
 await x.request('issue',x.issue)
 const file={...bills[0],sample:false,amount:'96.80',periodStart:plusDays(today,1),periodEnd:plusDays(today,28),digest:Array(32).fill(123).join('-')}
 const result=await x.request('add',{checked:true,items:[file]})
 assert.equal(result.state.homes[0].statements.length,2)
 assert.equal(upcoming(result.state.homes[0]).length,3)
 await x.request('add',{checked:true,items:[{...file,billType:'internet'}]},422)
})

test('indicative price covers two free homes and a flat A$9.90 per month from the third',()=>{
  assert.deepEqual([0,1,2,3,4,10].map(monthlyCents),[0,0,0,990,990,990])
})
test('invitation redemption, direct table denial, bridge and recovery checks',async()=>{
 const a=await makeUser(),b=await makeUser(),ticket=await invite()
 await assert.rejects(rpc(a,{p_action:'enrol',p_invite:ticket},'incorrect'))
 assert.equal(await store(a).enrol(ticket),true)
 assert.equal(await store(b).enrol(ticket),false)
 assert.equal(await store(b).load(null),null)
 await assert.rejects(db.transaction(async tx=>{await tx.exec('set local role authenticated;select * from settleroo_phase1.workspaces')}))
 await assert.rejects(db.transaction(async tx=>{await tx.exec("set local role anon;select public.settleroo_beta_store('load')")}))
 await store(a).save(null,0,{name:'first'})
 await store(a).save(null,1,{name:'second'})
 const old=(await db.query('select previous_snapshot from settleroo_phase1.workspaces where owner_id=$1',[a])).rows[0].previous_snapshot
 assert.deepEqual(old,{name:'first'})
 await store(a).save(null,2,old)
 assert.equal((await store(a).load(null)).snapshot.name,'first')
 await store(a).save(null,3,null)
 assert.equal((await db.query('select previous_snapshot from settleroo_phase1.workspaces where owner_id=$1',[a])).rows[0].previous_snapshot,null)
})
test('server validates identity and ignores injected identity headers',async()=>{
 const a=await makeUser()
 const opts={key:'anon',url:base,bridge,makeClient:()=>({auth:{getUser:async token=>({data:{user:token==='ok'?{id:a,email_confirmed_at:'now'}:null}})},rpc:async(name,params)=>({data:await rpc(a,params)})})}
 for(const [token,status] of [['',401],['Bearer nope',401],['Bearer ok',200]]){
   const r=await handle(new Request(base+'/api/workspace',{headers:{authorization:token,'oai-authenticated-user-id':'somebody-else'}}),opts)
   assert.equal(r.status,status)
 }
})
test('draft bootstrap persists only one credential and only returns its fingerprint',async()=>{
 const {deployBridge}=await import('./functions/accounts.mjs')
 let key=null
 const store={get:async()=>key,set:async(k,v,options)=>{assert.ok(options.onlyIfNew);key??=v}}
 await assert.rejects(deployBridge(store,false))
 const [a,b]=await Promise.all([deployBridge(store,true),deployBridge(store,true)])
 assert.equal(a,b)
 assert.equal(a,await deployBridge(store,false))
 const result=await handle(new Request(base+'/api/health'),{key:'anon',url:base,bridge:a})
 assert.equal((await result.json()).fingerprint,createHash('sha256').update(a).digest('hex'))
})

test('private surveys, founder-only data, verified email consent, withdrawal and removal',async()=>{
 const person=await setup(),boss=await makeUser(),outside=await makeUser()
 await db.query('insert into settleroo_phase1.founder(uid) values ($1)',[boss])
 await db.query("update auth.users set raw_app_meta_data=jsonb_build_object('operator',true) where id=$1",[boss])
 const ask=async(u,input,admin=false,origin=base)=>{
   const resp=await api(new Request(base+(admin?'/api/founder':'/api/feedback'),input?{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(input)}:{}),store(u),u)
   return [resp.status,await resp.json()]
 }
 const dashboard=async()=>{const [status,data]=await ask(boss,null,true);assert.equal(status,200);return data}
 const feedback={action:'submit',topic:'statement',stage:'statement',message:'Easy to check',rating:4}
 assert.equal((await ask(outside,feedback))[0],403)
 assert.equal((await ask(person.user,null,true))[0],403)
 assert.equal((await ask(person.user,{action:'dashboard',founder:true}))[0],422)
 assert.equal((await ask(person.user,{...feedback,consent:'true'}))[0],422)
 assert.equal((await ask(person.user,{...feedback,message:'person@example.invalid'}))[0],422)
 assert.equal((await ask(person.user,feedback,false,'https://other.invalid'))[0],403)
 await assert.rejects(rpc(boss,{research:'dashboard'},'wrong'))
 assert.equal((await ask(person.user,feedback))[0],200)
 const first=await dashboard()
 assert.equal(first.entries.length,1)
 assert.equal(first.volunteers.length,0)
 assert.equal(first.entries[0].rating,4)
 assert.equal(first.entries[0].author,undefined)
 assert.equal(JSON.stringify(first).includes(person.user),false)
 const review={action:'review',id:first.entries[0].id,reviewed:true}
 assert.equal((await ask(person.user,review,true))[0],403)
 assert.equal((await ask(boss,review,true))[1].entries[0].reviewed,true)
 assert.equal((await ask(person.user,{action:'optin',email:'fake@example.invalid',consent:true}))[1].consented,true)
 const second=await dashboard()
 assert.equal(second.volunteers[0].email,person.user+'@example.invalid')
 assert.equal(JSON.stringify(second.entries).includes('@'),false)
 assert.equal((await ask(person.user,{action:'withdraw'}))[1].consented,false)
 assert.equal((await dashboard()).volunteers.length,0)
 await ask(person.user,{...feedback,consent:true})
 assert.equal((await dashboard()).volunteers.length,1)
 await person.request('erase',{confirm:'DELETE'})
 assert.equal((await dashboard()).entries.length,0)
 assert.equal((await dashboard()).volunteers.length,0)
 await db.query('update auth.users set raw_app_meta_data=null where id=$1',[boss])
 assert.equal((await ask(boss,null,true))[0],403)
})
test('expense conversion needs review and home setup can resume',async()=>{
 const x=await setup('expense')
 await x.add()
 const value={...x.value,mode:'share'}
 await x.request('home',{value},422)
 const r=await x.request('home',{value,convert:true})
 assert.equal(r.state.homes[0].bills.length,3)
 assert.equal(r.state.homes[0].statements.length,0)
 const extra={...value,address:'2 Fictional Road',name:'Lake House',people:[],expected:['gas','internet']}
 const draft=await x.request('home',{home:null,setup:true,value:extra})
 assert.equal(draft.state.homes[1].people.length,0)
 const ready=await x.request('home',{home:draft.home,value:{...extra,people:value.people}})
 assert.deepEqual(ready.state.homes[1].expected,['gas','internet'])
})
