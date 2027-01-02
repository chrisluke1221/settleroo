const fs=require('fs')
const {JSDOM}=require('jsdom')
const {fireEvent}=require('@testing-library/dom')
const assert=require('node:assert/strict')
const read=async name=>process.argv[2]?(await fetch(process.argv[2]+'/workspace/'+name)).text():fs.readFileSync(__dirname+'/../dist/property-review/'+name,'utf8')
async function main(){
 const w=new JSDOM(await read('index.html'),{url:'https://test.invalid/?example=rent',runScripts:'outside-only',pretendToBeVisual:true}).window
 const calls=[]
 Object.assign(w,{TextEncoder,TextDecoder,Headers,Request,Response,AbortController,AbortSignal,structuredClone,scrollTo(){},
  fetch:async url=>{calls.push(url);throw Error('unexpected network')}})
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
 w.HTMLDialogElement.prototype.close=function(){this.open=false}
 const d=w.document
 const tick=()=>new Promise(done=>setTimeout(done,18))
 const click=async text=>{
  const b=Array.from(d.querySelectorAll('button')).find(el=>el.textContent.trim().startsWith(text))
  assert.ok(b&&!b.disabled,text);fireEvent.click(b);await tick()
 }
 const change=async (selector,value)=>{fireEvent.change(d.querySelector(selector),{target:{value}});await tick()}
 const amounts=()=>Array.from(d.querySelectorAll('.totals strong'),el=>el.textContent)
 try{
  w.eval(await read('preview.js'))
  for(let i=0;i<20&&!amounts().length;i++)await tick()
  assert.deepEqual(amounts(),['$1,200.00','$600.00','$600.00','$0.00'])
  await click('Overdue');await click('Taylor');await click('Simulate tenant report')
  assert.match(d.body.textContent,/Awaiting confirmation/)
  assert.deepEqual(amounts(),['$1,200.00','$600.00','$600.00','$0.00'])
  await click('Review transfer');await click('I haven’t received');await click('Apply to test copy')
  assert.doesNotMatch(d.body.textContent,/Awaiting confirmation/)
  assert.deepEqual(amounts(),['$1,200.00','$600.00','$600.00','$0.00'])
  await click('Simulate tenant report');await click('Review transfer')
  assert.match(d.querySelector('dialog').textContent,/21 Dec 2026/)
  await change('dialog input[type=date]','2026-12-21')
  await click('Review payment');await click('Apply to test copy')
  assert.deepEqual(amounts(),['$600.00','$0.00','$600.00','$0.00'])
  await click('Change schedule')
  assert.equal(d.querySelector('dialog input[type=date]').value,'2027-01-05')
  await change('dialog select','monthly');await click('Review schedule')
  assert.match(d.querySelector('dialog').textContent,/31 Jan 2027/)
  await click('Apply to test copy')
  assert.match(d.body.textContent,/From 5 Jan 2027/)
  assert.deepEqual(calls,[])
  console.log('PASS isolated rent walkthrough, exact payment, next period untouched, schedule and no network')
 }finally{w.close()}
}
main().catch(e=>{console.error(e.message.slice(0,220));process.exitCode=1})
