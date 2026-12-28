// Only synthetic responses. Never use a real mailbox, identity or tenant.
const {JSDOM,VirtualConsole}=require('jsdom')
const {fireEvent}=require('@testing-library/dom')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const read=name=>fs.readFileSync(__dirname+'/../dist/property-review/'+name,'utf8')
async function main(returning=false){
 const fixture=(await import('./examples.mjs')).sample()
 const errors=[],calls=[]
 const w=new JSDOM(read('index.html'),{url:'https://property.invalid/'+(returning?'?code=synthetic-code':''),runScripts:'outside-only',
   pretendToBeVisual:true,virtualConsole:new VirtualConsole().on('jsdomError',e=>errors.push(e.message))}).window
 Object.assign(w,{TextEncoder,TextDecoder,Headers,Request,Response,AbortController,AbortSignal,structuredClone,scrollTo(){}})
 Object.defineProperty(w,'crypto',{value:globalThis.crypto})
 const user={id:'owner',email:'test@example.invalid'}
 const session={access_token:'test-access',refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,user}
 w.fetch=async(input,opts={})=>{
   const u=new URL(input.url||input),route=u.pathname
   const body=JSON.parse(opts.body||'{}')
   calls.push({route,method:opts.method,body})
   if(route==='/auth/v1/token')return Response.json(session)
   if(route==='/auth/v1/otp')return Response.json({})
   if(route==='/auth/v1/verify')return body.token==='12345678'?Response.json(session):Response.json({message:'expired'},{status:403})
   if(route==='/auth/v1/logout')return new Response(null,{status:204})
   if(route.startsWith('/rest/v1/')&&opts.method==='GET'&&u.searchParams.get('landlord_id')==='eq.owner'){
     const rows=fixture[route.split('/').pop()].map(x=>({...x,landlord_id:user.id}))
     return Response.json(rows,{headers:{'Content-Range':'0-'+(rows.length-1)+'/'+rows.length}})
   }
   errors.push('unexpected request '+route)
   throw Error('unexpected request')
 }
 const doc=w.document,select=q=>doc.querySelector(q),has=t=>doc.body.textContent.includes(t)
 async function wait(t){
   for(let i=0;i<100;i++){
     if(has(t))return
     await new Promise(r=>setTimeout(r,20))
   }
   throw Error('Missing '+t+' / '+doc.body.textContent.slice(0,500)+' / '+errors.join(' '))
 }
 const press=async name=>{
   const button=[...doc.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith(name))
   assert.ok(button&&!button.disabled,'missing or disabled '+name)
   fireEvent.click(button)
   await new Promise(r=>setTimeout(r,10))
 }
 const change=async(selector,value)=>{assert.ok(select(selector),selector+" missing "+doc.body.textContent.slice(0,140));fireEvent.change(select(selector),{target:{value}});await new Promise(r=>setTimeout(r,5))}
 try{
   if(returning)w.localStorage.setItem('settleroo-read-only-code-verifier',JSON.stringify('sample-test-verifier'))
   w.eval(read('preview.js'))
   if(returning){
     await wait('Who owes me?')
     assert.equal(calls[0].route,'/auth/v1/token')
     assert.equal(calls[0].body.auth_code,'synthetic-code')
     assert.equal(calls[0].body.code_verifier,'sample-test-verifier')
     assert.equal(w.location.search,'')
     assert.deepEqual(errors,[])
     console.log('PASS simulated OAuth callback, code exchange and URL clean-up')
     return
   }
   await wait('Try the code demo')
   await press('Try the code demo')
   await change('.otp','00000000')
   await press('Open sample portfolio')
   await wait('didn’t match')
   await change('.otp','4829 1376')
   await press('Open sample portfolio')
   await wait('Who owes me?')
   assert.deepEqual([...doc.querySelectorAll('.totals strong')].map(n=>n.textContent),['$670.00','$90.00','$560.00','$20.00'])
   await change('[aria-label="Payment status"]','Repeat late')
   assert.equal(doc.querySelectorAll('.who.pick').length,1)
   await press('Alex')
   await wait('2 of 3')
   await change('[aria-label="Charges"]','Utilities')
   assert.equal(doc.querySelectorAll('.record').length,3)
   assert.ok(has('$40.00 paid'))
   await press('Back to portfolio')
   await change('[aria-label="Property"]','bay')
   await press('Review statements')
   await wait('Remaining for these bills')
   assert.equal(select('.banner strong').textContent,'$90.00')
   await press('Sam')
   assert.equal(select('.banner strong').textContent,'$0.00')
   assert.ok(!select('.split section:last-child').textContent.includes('Alex'))
   await press('Rent')
   await wait('Rent history')
   await press('Exit demo')
   await wait('Try the code demo')
   assert.deepEqual(calls,[])
   const codes=has('Email me a code')
   if(codes||has('Email me a sign-in link')){
     await change('input[type=email]',user.email)
     await press(codes?'Email me a code':'Email me a sign-in link')
     await wait(codes?'Enter your code':'Check your email')
     assert.equal(calls[0].body.create_user,false)
     if(codes){
       await change('.otp','98765432')
       await press('Verify and continue')
       await wait('incorrect or expired')
       await change('.otp','12345678')
       await press('Verify and continue')
     }else{
       await press('Back to sign in')
       await press('Use my password')
     }
   }
   if(!codes){
     await change('input[type=email]',user.email)
     await change('input[type=password]','sample-password')
     await press('Sign in')
   }
   await wait('Who owes me?')
   await press('Refresh')
   await wait('Who owes me?')
   assert.equal(calls.filter(c=>c.route.startsWith('/rest/v1/')).length,8)
   assert.ok(!JSON.stringify(w.localStorage).includes('Bay House'))
   await press('Sign out')
   await wait('Try the code demo')
   assert.ok(!has('Bay House'))
   assert.ok(!JSON.stringify(w.localStorage).includes('test-access'))
   assert.deepEqual(errors,[])
   console.log('PASS demo isolation, figures, history, statements, '+(codes?'OTP error and recovery':'password sign-in')+', refresh and logout with mock service')
 }finally{w.close()}
}
main().then(()=>process.argv.includes('--callbacks')&&main(true)).catch(e=>{console.error(e.message.slice(0,900));process.exitCode=1})
