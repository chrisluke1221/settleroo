import React,{useContext,useEffect,useRef,useState} from 'react'
import {createPortal} from "react-dom"
import {ArrowRight,Check,Copy,Edit3,Mail,Printer,X} from 'lucide-react'
import {fields,correction,limit,message} from './actions.mjs'

export const Workspace=React.createContext(null)

export function Panel({title,close,children,busy=false}){
  const modal=useRef()
  useEffect(()=>{
    const dialog=modal.current
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  return <dialog ref={modal} aria-labelledby="panel-title" onCancel={e=>{e.preventDefault();if(!busy)close()}}>
    <div className="bar"><h2 id="panel-title">{title}</h2>
      <button type="button" aria-label="Close" disabled={busy} onClick={close}><X/></button>
    </div>{children}
  </dialog>
}

export function Edit({table,row}){
  const {demo,save}=useContext(Workspace)
  const [values,set]=useState(null),[review,confirm]=useState(false),[busy,wait]=useState(false)
  const [error,fail]=useState(''),[saved,notify]=useState(false)
  const pending=useRef(false)
  const label=table==='properties'?'property':'tenant'
  const start=()=>{
    set(Object.fromEntries(Object.keys(fields[table]).map(k=>[k,row[k]??''])))
    confirm(false);fail('');notify(false)
  }
  const close=()=>{if(!pending.current)set(null)}
  function prepare(e){
    e.preventDefault()
    try{
      const delta=correction(table,row,values)
      if(!Object.keys(delta).length)return fail('Change a detail first, or cancel to go back.')
      fail('');confirm(delta)
    }catch(err){fail(err.message)}
  }
  async function submit(){
    if(pending.current||!review||error)return
    pending.current=true;wait(true)
    try{
      await save(table,row,review)
      set(null);notify(true)
    }catch{
      fail('We couldn’t confirm this save. Close this window and refresh to check the latest details before trying again.')
    }finally{pending.current=false;wait(false)}
  }
  return <>
    <div className="edit"><button onClick={start}><Edit3/> Edit {label}</button>
      {saved&&<small role="status"><Check/> {demo?'Updated in demo':'Saved to your account'}</small>}
    </div>
    {values&&<Panel title={review?'Review changes':'Edit '+label} close={close} busy={busy}>
      <p>{row.name} · {row.property?.name||row.address}</p>
      {!review?<form className="editor" onSubmit={prepare}>
        {Object.entries(fields[table]).map(([k,name])=><label key={k}>{name}
          <input value={values[k]} required maxLength={limit(k)} autoComplete="off"
            onChange={e=>{set({...values,[k]:e.target.value});fail('')}}/>
        </label>)}
        <small>{demo?'Sample changes reset when you leave the demo.':'Only correct details for this '+label+'. You’ll review changes before saving.'} Existing bills and payments stay unchanged.</small>
        {error&&<p className="warning" role="alert">{error}</p>}
        <div className="bar"><button type="button" onClick={close}>Cancel</button>
          <button className="btn-primary">Review changes <ArrowRight/></button></div>
      </form>:<div className="editor">
        {Object.entries(review).map(([k,v])=><div className="diff" key={k}>
          <small>{fields[table][k]}</small><del>{row[k]||'Empty'}</del><b>{v}</b>
        </div>)}
        <p className={demo?'note':'warning'}>{demo?'Demo only. Nothing will change in your account.':'This updates your live '+label+' record. Bills and payments stay unchanged. No tenant will be contacted.'}</p>
        {error?<p className="warning" role="alert">{error}</p>:<div className="bar">
          <button disabled={busy} onClick={()=>confirm(false)}>Back to edit</button>
          <button className="btn-primary" disabled={busy} onClick={submit}>{busy?'Saving…':demo?'Save in demo':'Confirm live update'}</button>
        </div>}
      </div>}
    </Panel>}
  </>
}

export function Draft({person,asOf,month}){
  const {demo,inbox,deliver,live}=useContext(Workspace)
  const [open,show]=useState(false),[approved,approve]=useState(false),[copy,status]=useState('')
  const draft=message(person,asOf,month)
  if(!draft)return null
  const type=month?'statement':'reminder'
  if(draft.blocked)return <p className="warning">Check the flagged bills before preparing a {type}.</p>
  const sent=inbox.get(draft.key)
  const content=sent||draft
  const launch=()=>{show(true);approve(false);status('')}
  async function copyDraft(){
    try{
      await navigator.clipboard.writeText(content.subject+'\n\n'+content.body)
      status('Draft copied. Nothing was sent.')
    }catch{status('Select the message text to copy it manually.')}
  }
  return <div className="compose">
    <button className="btn-secondary" onClick={launch}><Mail/>{sent?'Open sample inbox':month?'Preview email':'Preview reminder'}</button>
    {!month&&!sent&&<small>Overdue charges only</small>}
    {sent&&<small><Check/> Simulated · 1 message</small>}
    {open&&!demo&&createPortal(<div id="print-draft"><b>Settleroo · Draft</b><h2>{content.subject}</h2><div className="body">{content.body}</div></div>,document.body)}
    {open&&<Panel title={sent?'Sample inbox':month?'Monthly statement':'Payment reminder'} close={()=>show(false)}>
      <div className="post">
        <div className="bar"><span className="eyebrow">{demo?'Settleroo · Sample':'Settleroo · Draft'}</span>
          <span className="label">{content.total} {month?'remaining':'overdue'}</span></div>
        <h3>{content.subject}</h3>
        <div className="body">{content.body}</div>
      </div>
      {sent?<div className="confirm" role="status"><Check/> One simulated message. No email was sent.</div>:
        demo?<div className="editor">
          <label className="approval"><input type="checkbox" checked={approved} onChange={e=>approve(e.target.checked)}/>
            I checked the recipient, amounts and dates.</label>
          <button className="btn-primary" disabled={!approved} onClick={()=>{if(approved)deliver(draft)}}>Simulate sending one {type} <ArrowRight/></button>
          <small>Delivered to this demo only. No email leaves Settleroo.</small>
        </div>:live&&MAIL_READY&&month?<StatementDelivery person={person} month={month}/>:<>
          <p className="note">Draft only. Check the recipient and recent payments before sharing. Automatic delivery is off.</p>
          <div className="bar"><button onClick={()=>window.print()}><Printer/> Print / Save PDF</button>
            <button className="btn-primary" onClick={copyDraft}><Copy/> Copy draft</button></div>
          {copy&&<p role="status">{copy}</p>}
        </>}
    </Panel>}
  </div>
}

function StatementDelivery({person,month}){
  const {api,commit,source}=useContext(Workspace)
  const [review,set]=useState(null),[ready,approve]=useState(false),[busy,wait]=useState(false),[error,fail]=useState('')
  const saved=source.workspace_statements?.find(x=>x.tenant_id===person.id&&x.period.startsWith(month))
  const params={tenant:person.id,property:person.property_id,month}
  async function submit(){
    if(busy)return
    wait(true)
    try{
      if(!review)set(await api.action('statement',params))
      else if(ready)await commit('send',{...params,confirmed:true,review})
    }catch{fail(review?'Delivery unconfirmed. Check the provider and refresh. Do not resend.':'Check the tenant email, balance and previous deliveries.')}
    finally{wait(false)}
  }
  if(saved)return <p className="note">{saved.accepted_at?'Accepted by the email provider.':'Submission recorded. Check provider status before taking further action.'}</p>
  if(error)return <p className="warning" role="alert">{error}</p>
  return <div className="editor">
    {review&&<>
      <b>Send only to {review.to}</b><h3>{review.subject}</h3><div className="body">{review.text}</div>
      <label className="approval"><input type="checkbox" checked={ready} onChange={e=>approve(e.target.checked)}/>
        I checked this recipient and each charge. Send one email and lock these bills.</label>
    </>}
    <button className="btn-primary" disabled={busy||!!review&&!ready} onClick={submit}>
      {busy?'Please wait…':review?'Confirm and email tenant':'Check recipient and final email'}</button>
  </div>
}
