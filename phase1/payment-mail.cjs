// Run the deployed handlers with an in-memory query adapter and no network.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const base={landlord_id:'owner',access_token:'old',owed_amount:600,amount_paid:200,
  payment_reported_at:null,expires_at:'2099-01-01', status:'viewed',carried_forward_into_split_id:null,
  bills:{bill_type:'rent',due_date:'2020-01-01'},tenants:{email:'test@example.invalid'}}
async function run(name,changes={},auth='test'){
 const row={...base,...changes}, mail=[], renewals=[]
 let handler
 const client={auth:{getUser:async()=>({data:{user:{id:'owner'}}})},
   rpc:async(fn)=>{renewals.push(fn);return {data:'renewed'}},
   from(table){
     const query={data:table==='bill_splits'?[row]:[],
       single(){return {data:row}},
       is(k,v){this.data=this.data.filter(r=>r[k]===v);return this},
       gt(k,v){this.data=this.data.filter(r=>Date.parse(r[k])>Date.parse(v));return this}}
     for(const k of ['select','eq','neq','lt','or','in','update','insert'])query[k]=()=>query
     return query
   }}
 const source=fs.readFileSync(__dirname+'/../supabase/functions/'+name+'/index.ts','utf8').replace(/^import .*$/m,'')
 vm.runInNewContext(source,{Response,createClient:()=>client,
   Deno:{env:{get:()=> 'test'},serve:fn=>{handler=fn}},
   fetch:async(_,options)=>{mail.push(JSON.parse(options.body));return {ok:true}}})
 const res=await handler(new Request('https://test.invalid',{method:'POST',headers:{Authorization:'Bearer '+auth},body:'{"splitId":"test"}'}))
 return {status:res.status,mail,renewals}
}
async function test(){
 const send='send-bill-email', remind='send-overdue-reminders'
 const expired={expires_at:'2000-01-01'},pending={payment_reported_at:'2027-01-02'}
 for(const [name,changes,auth,status] of [[send,pending,'test',409],[send,{...expired,landlord_id:'other'},'test',403],
   [remind,{},'wrong',401],[remind,pending,'test',200],[remind,expired,'test',200]]){
   assert.deepEqual(await run(name,changes,auth),{status,mail:[],renewals:[]})
 }
 for(const [name,changes,renew] of [[send,expired,true],[send,{},false],[remind,{},false]]){
   const result=await run(name,changes)
   assert.equal(result.status,200)
   assert.deepEqual(result.renewals,renew?['revoke_bill_split_token']:[])
   assert.equal(result.mail.length,1)
   assert.match(result.mail[0].html,/\$400\.00/)
   assert.match(result.mail[0].html,renew?/bill\/renewed/:/bill\/old/)
 }
 console.log('PASS isolated mail handlers, pending skips, expired reminders, owner renewal, remaining balance')
}
test().catch(e=>{console.error(e);process.exitCode=1})
