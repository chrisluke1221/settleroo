// Compiled journey with simulated Supabase Auth, the actual preview service and PGlite.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const { fireEvent } = require('@testing-library/dom');
const origin = 'https://test.invalid';
const build = resolve(process.argv[2] || 'preview');
const dom = new JSDOM(readFileSync(resolve(build,'index.html'),'utf8'), { url:origin+'/', runScripts:'outside-only' });
const w = dom.window;
const doc = w.document;
w.scrollTo = () => {};
w.HTMLElement.prototype.showModal = function(){ this.open = true; };
w.HTMLElement.prototype.close = function(){ this.open = false; };
Object.defineProperty(w,'crypto',{ value:globalThis.crypto });
w.TextDecoder=TextDecoder;w.TextEncoder=TextEncoder

Object.assign(w,{Headers,Request,Response,AbortController,AbortSignal,structuredClone})
const calls=[]
let pg,uid
w.fetch=async(path,options={})=>{
 if(String(path).includes('/auth/v1/token')){
   return Response.json({access_token:'sample-access',refresh_token:'sample-refresh',token_type:'bearer',expires_in:3600,user:{id:uid,email:'tester@example.invalid',email_confirmed_at:'2026-12-22T00:00:00Z'}})
 }
 calls.push(path)
 assert.equal(options.headers.Authorization,'Bearer sample-access')
 const {api}=await import('./service.mjs')
 return api(new Request(origin+path,{...options,headers:{...options.headers,origin}}),pg.store(uid),uid)
}
const find = (selector,part='') => [...doc.querySelectorAll(selector)].find(n => n.textContent.includes(part));
async function wait(selector,part){
  for(let i=0;i<150;i++){
    const node = find(selector,part);
    if(node) return node;
    await new Promise(resolve => setTimeout(resolve,20));
  }
  throw Error('Missing '+selector+' '+part+' in '+doc.body.textContent.slice(0,840));
}
async function click(text){ (await wait('button,a',text)).click(); }
const field = label => find('label',label).querySelector('input');
async function run(){
  pg=await (await import('./database-test.mjs')).start();uid=await pg.user()
  w.eval(readFileSync(resolve(build,'app.js'),'utf8'));

  w.Blob=Blob; w.File=File; w.ReadableStream=ReadableStream; w.TransformStream=TransformStream
  w.Worker=class {
    constructor(url){assert.equal(url,'/bill-reader/pdf.js')}
    async postMessage(bytes){
      global.self=global
      require('./public/bill-reader/pdf.js')
      global.postMessage=data=>this.onmessage({data})
      await global.onmessage({data:bytes})
    }
    terminate(){}
  }
  const change=(field,val)=>fireEvent.change(field,{target:{value:val}})
  await wait('h1','Split shared bills')
  assert.ok(!find('label','Password'))
  assert.ok(find('tfoot','130.00')&&find('tfoot','80.00'))
  await click('30 days')
  await wait('tfoot','105.00')
  assert.equal(doc.querySelectorAll('tfoot td')[1].textContent,'$105.00')
  for(let days=1;days<=30;days++){
    change(doc.querySelector('input[type=range]'),String(days))
    const amounts=[...doc.querySelectorAll('tfoot td')].map(n=>Math.round(Number(n.textContent.slice(1))*100))
    assert.equal(amounts[0]+amounts[1],21000)
  }
  await click('Watch the tour')
  await click('Pause')
  await click('Track what’s still owed')
  await wait('.lp-due','$30.00')
  await click('Pricing')
  await wait('.lp-plan','A$9.90')
  w.location.hash='#faq'
  await wait('summary','Where are my existing homes')
  await click('Sign in')
  await wait('label','Password')
  await click('Try the demo')
  console.log('PASS homepage, 30 occupancy splits, tour controls, pricing, sign-in and demo navigation')
  await wait('h1','One clear statement')
  await click('Try the three-home demo')
  await click('Check Linden Court')
  await wait('p','All three bills')
  await click('Simulate gas arrival')
  await click('Try a duplicate')
  await wait('p','Duplicate stopped')
  await click('Check electricity')
  await click('Total balance')
  await wait('[role=alert]','includes')
  assert.equal(find('button','Review the split').disabled,true)
  await click('Current charges')
  await click('Review the split')
  await wait('tfoot','130.00')
  await wait('tfoot','80.00')
  await click('30 days')
  await wait('tfoot','105.00')
  await click('15 days')
  await wait('tfoot','130.00')
  await click('Preview statements')
  await click('Preview Sam')
  await click('Open tenant bill')
  await wait('.home-balance','80.00')
  assert.ok(!find('main','Alex'))
  await click('Back to household')
  await wait('label','I checked the amounts')
  field('I checked the amounts').click()
  await click('Simulate 2 emails')
  await click('Open Alex')
  await click('Open tenant bill')
  await wait('.home-balance','130.00')
  assert.ok(!find('main','Sam Lee'))
  await click('Report transfer')
  await wait('p','Awaiting manager')
  await click('Manager view')
  await wait('label','New amount')
  change(field('New amount'),'100')
  await click('Confirm receipt')
  await wait('.home-balance','30.00')
  await click('See demo results')
  await wait('.ob-big','110.00')
  assert.ok(find('.ob-row','80.00'))
 assert.equal(calls.length,0)
 console.log('PASS guided demo without API calls')
 await click('Open my workspace')
 await wait('label','Email')
 change(field('Email'),'tester@example.invalid')
 change(field('Password'),'test-value')
 await click('Sign in')
 await wait('label','Invitation code')
 change(field('Invitation code'),'invalid-sample')
 await click('Activate workspace')
 await wait('[role=alert]','expired or is already in use')
 assert.ok(!find('label','Workspace name'))
 change(field('Invitation code'),await pg.invite())
 await click('Activate workspace')
 await wait('label','Workspace name')
 change(field('Workspace name'),'My place')
 field('fictional residents').click()
 await click('Create free workspace')
 await click('Add first home')
 await click('Use Bay House')
 await wait('label','Moved in')
 change(field('Days before supplier payment'),'5')
 await click('Save home')
 await click('Try three sample bills')
 await wait('label','I checked')
 field('I checked').click()
 await click('Add 3 bills')
 await click('Review combined statements')
 await wait('label','I checked the recipients')
 await wait('.sheet','130.00')
 const {day}=await import('./scripts/design/ledger.mjs')
 const {plusDays}=await import('./scripts/design/local/cycles.mjs')
 const deadline=field('Resident deadline')
 assert.equal(deadline.value,plusDays(day(),5))
 field('I checked the recipients').click()
 change(deadline,plusDays(day(),4))
 assert.equal(find('button','Create 2 statements').disabled,true)
 change(deadline,plusDays(day(),5))
 field('I checked the recipients').click()
 console.log('PASS invalid invitation recovery, five-day lead time and reapproval after deadline edit')
 await click('Create 2 statements')
 await click('Create private link')
 const url=(await wait('a','Open as resident')).href
 await click('Open as resident')
 await click('Accept and view statement')
 await wait('.sheet','130.00')
 assert(!find('main','Sam Lee'))
 await click('Report test transfer')
 await wait('.sheet','Transfer reported')
 await click('Return to my workspace')
 await click('reported a transfer')
 await wait('label','New amount')
 change(field('New amount'),'100')
 field('I verified').click()
 await click('Confirm receipt')
 await wait('.sheet','30.00')
 await wait('p','Receipt saved')
 await click('Revoke link')
 await wait('p','Previous access removed')
 w.location.hash=new URL(url).hash
 await wait('[role=alert]','unavailable')
 await click('Return to my workspace')
 await wait('.metrics','110.00')
 console.log('PASS account, home, bills, statements, scoped resident report, confirmation and revocation')
 await click('Bay House')
 await wait('a','Add bill')
 await click('Add bill')
 await click('Import a file')
 const file=await wait('input[type=file]')
 fireEvent.change(file,{target:{files:[new File([readFileSync('public/match.pdf')],'match.pdf',{type:'application/pdf'})]}})
 await wait('.notice','96.80')
 assert.equal(field('Supplier').value,'Alinta Energy')
 assert.equal(field('Current charges (AUD)').value,'96.80')
 await click('Import a file')
 const credit=await wait('input[type=file]')
 fireEvent.change(credit,{target:{files:[new File([readFileSync('public/credit.pdf')],'credit.pdf',{type:'application/pdf'})]}})
 await wait('.notice','Amount needs manual review')
 assert.equal(field('Current charges (AUD)').value,'')
 console.log('PASS local PDF worker and credit review without a stale amount')
 await click('Account')
 const slider=await wait('input[type=range]')
 for(const n of [1,2,3,10,2]){
   change(slider,String(n))
   await wait('output',n<=2?'Free':'A$9.90 per month total')
 }
 await click('Homes')
 await click('Add home')
 await click('Use Bay House')
 await wait('label','Moved in')
 await click('Save home')
 await wait('h1','Bay House 2')
 await click('Homes')
 await click('Add home')
 await wait('p','Adding home 3 is free during beta.')
 await click('Use Bay House')
 await wait('label','Moved in')
 await click('Save home')
 await wait('h1','Bay House 3')
 await click('Account')
 await wait('output','A$9.90 per month total')
 assert.equal(find('input[type=range]').value,'3')
 console.log('PASS signup price preview, third home notice, flat cost and saved count')
 await wait('label','Type DELETE')
 change(field('Type DELETE'),'DELETE')
 await click('Delete my workspace')
 await wait('h2','Create your workspace')
 console.log('PASS workspace deletion')
}
run().then(()=>process.exit(0)).catch(e=>{console.error(e.message.slice(0,820),doc.body.textContent.slice(0,760));process.exit(1)})
