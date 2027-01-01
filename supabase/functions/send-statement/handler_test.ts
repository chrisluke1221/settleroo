import assert from 'node:assert/strict'
import {handle} from './handler.ts'
const env={WORKSPACE_DELIVERY:'enabled',WORKSPACE_FROM:'sender@example.invalid',RESEND_API_KEY:'mail',
 SUPABASE_URL:'https://db.invalid',SUPABASE_ANON_KEY:'public',SUPABASE_SERVICE_ROLE_KEY:'service'}
const req=(confirmed=true)=>new Request('https://local.invalid',{method:'POST',headers:{
 origin:'https://settleroo.netlify.app',authorization:'Bearer test'},
 body:JSON.stringify({tenant:'a',month:'2027-01',property:'b',confirmed,review:{to:'ignored@example.invalid'}})})
Deno.test('disabled and unconfirmed requests never dispatch',async()=>{
 const deny=()=>{throw Error('no network')}
 assert.equal((await handle(req(),{},deny)).status,503)
 assert.equal((await handle(req(false),env,deny)).status,400)
})
Deno.test('send once to the database recipient, record acceptance, refuse a repeat',async()=>{
 const calls:string[]=[]
 let used=false
 const mock=async (url:RequestInfo|URL,options?:RequestInit)=>{
  calls.push(String(url))
  const headers=new Headers(options?.headers)
  if(String(url).endsWith('workspace_statement')){
   assert.equal(headers.get('authorization'),'Bearer test')
   if(used)return new Response(null,{status:409})
   used=true
   return Response.json({id:'example',to:'sample@example.invalid',text:'Verified',subject:'Bill'})
  }
  if(String(url).endsWith('/emails')){
   assert.deepEqual(JSON.parse(String(options?.body)).to,['sample@example.invalid'])
   assert.equal(headers.get('Idempotency-Key'),'statement/example')
   assert.equal(headers.get('authorization'),'Bearer mail')
   return Response.json({id:'provider'})
  }
  assert.equal(headers.get('authorization'),'Bearer service')
  return new Response(null,{status:204})
 }
 assert.equal((await handle(req(),env,mock)).status,200)
 assert.equal((await handle(req(),env,mock)).status,409)
 assert.equal(calls.length,4)
})
