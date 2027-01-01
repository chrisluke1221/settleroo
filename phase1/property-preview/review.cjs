const fs=require('fs')
const assert=require('node:assert/strict')
const {JSDOM}=require('jsdom')
const {fireEvent}=require('@testing-library/dom')
async function review(){
 const base=process.argv[2]||'https://draft.invalid'
 const read=async file=>process.argv[2]?await (await fetch(base+file)).text():fs.readFileSync(__dirname+'/../../build'+file,'utf8')
 const html=await read('/workspace/index.html')
 assert.match(html,/workspace\/preview.js/)
 const w=new JSDOM(html,{url:base+'/workspace/?example=bills',runScripts:'outside-only',pretendToBeVisual:true}).window
 const calls=[]
 Object.assign(w,{ReadableStream,TransformStream,Blob,File,TextEncoder,TextDecoder,Headers,Request,Response,AbortController,AbortSignal,structuredClone,scrollTo(){},
 fetch:async url=>{calls.push(url);throw Error('unexpected network')}})
 Object.defineProperty(w,'crypto',{value:globalThis.crypto})
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
 w.HTMLDialogElement.prototype.close=function(){this.open=false}
 w.Worker=class {
    constructor(url){assert.equal(url,'/bill-reader/pdf.js')}
    async postMessage(bytes){
      global.self=global
      require('../../build/bill-reader/pdf.js')
      global.postMessage=data=>this.onmessage({data})
      await global.onmessage({data:bytes})
    }
    terminate(){}
 }
 const d=w.document
 const tick=()=>new Promise(r=>setTimeout(r,20))
 const click=async text=>{
  for(let i=0;i<100;i++){
   const button=[...d.querySelectorAll('button')].find(el=>el.textContent.includes(text)&&!el.disabled)
   if(button){fireEvent.click(button);await tick();return}
   await tick()
  }
  throw Error('Missing '+text+' '+d.body.textContent.slice(-500))
 }
 try{
  w.eval(await read('/workspace/preview.js'))
  await click('Supplier inbox');await click('Load 3 sample')
  for(const [name,amount] of [['Alinta Energy',90],['Sumo',60],['Example Broadband',60]]){
   await click(name)
   assert.equal(Number(d.querySelector('dialog input[inputmode=decimal]').value),amount,d.querySelector('dialog').textContent)
   await click('Preview split')
   assert.match(d.querySelector('dialog').textContent,/2027-01-02/)
   await click('Add to test statement')
  }
  await click('Review statements')
  assert.equal(d.querySelector('.banner strong').textContent,'$105.00')
  await click('Preview email')
  assert.doesNotMatch(d.querySelector('dialog .body').textContent,/Sam|Rent/)
  fireEvent.click(d.querySelector('dialog input[type=checkbox]'));await tick()
  await click('Simulate sending one statement')
  assert.match(d.body.textContent,/One simulated message/)
  assert.deepEqual(calls,[])
  console.log('PASS integrated review, three MIME emails and PDF extracts, split, $105, private sample statement, no account requests')
 }finally{w.close()}
}
review().catch(e=>{console.error(e.message.slice(0,800));process.exitCode=1})
