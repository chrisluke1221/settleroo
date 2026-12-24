import {pdfCharge} from './charges.mjs'
import React,{useRef,useState,useEffect} from 'react'
import {Action,Dialog} from '../../src/components/Controls'
import {readUtilityFile} from './readUtilityFile'
import {readMessage} from './message.mjs'


export default function Import({localOnly=false,scope,properties,close,receive,today}){
  const [property,setProperty]=useState(scope==='all'?'':scope)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const busy=useRef(null)
  useEffect(()=>()=>busy.current?.abort(),[])
  async function open(file){
    if(!file||busy.current)return
    const controller=new AbortController()
    const signal=controller.signal
    busy.current=controller
    setError('')
    try{
      setMessage('Reading in your browser…')
      if(file.size>12*1024*1024)throw Error('size')
      const email=/\.eml$/i.test(file.name)
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))).join('-')
      const result=await (email?readMessage:readUtilityFile)(file,signal,setMessage)
      if(signal.aborted)return
        const row={id:crypto.randomUUID(),digest,property,provider:result.provider,fields:result.fields,received:today,
          flags:result.warnings,suggestion:result.candidate,pdfCharge:result.image?'':pdfCharge(result.hits,!email),source:email?'Email · compare with your statement':result.image?'Image · verify all digits':'PDF · verify current charges',
          figures:result.hits.map(h=>h.label+' · '+(h.cents<0?'−':'')+'$'+(Math.abs(h.cents)/100).toFixed(2))}
        if(!row.suggestion&&!row.flags.length)row.flags.push('Check current charges against the original.')
        await receive(row)
    }catch(e){
      if(!signal.aborted)setError(e.message==='repeat'?'This file has already been imported. Check your bills.':
        e.message==='size'?'File too large. Check the limits below.':'Could not read this file. Try a text PDF or start with a blank form.')
    }finally{busy.current=null;if(!signal.aborted)setMessage('')}
  }
  return <Dialog title="Import a bill" onClose={close}>
    <div className="stack">
      <p>Use fictional or redacted examples only. Your browser reads the file. {localOnly?'Only reviewed fields and a file fingerprint are saved when you add the bill.':'The test workspace saves bill fields, figures and a duplicate check, never the original file.'}</p>

      <label>PDF, screenshot, photo or Gmail message<input type="file" className="input-field" accept=".eml,.pdf,.png,.jpeg,.jpg,.heic,.heif" disabled={!!message} onChange={e=>{open(e.target.files[0]);e.target.value=''}}/></label>
      <p className="muted">Text PDF up to 5 MiB, image up to 12 MiB or .eml up to 10 MiB. In Gmail, choose More → Download message.</p>
      <div className="tools"><a className="back" href="/match.pdf" download>Sample PDF</a><a className="back" href="/credit.pdf" download>Credit example</a></div>
      {message&&<p role="status">{message}</p>}
      {error&&<p className="caution" role="alert">{error}</p>}
      {!message&&<Action onClick={()=>receive({id:crypto.randomUUID(),fields:{},property,received:today,source:'Manual entry',flags:['Check all amounts and dates against the original.'],figures:[]})}>Start with a blank form</Action>}
    </div>
  </Dialog>
}
