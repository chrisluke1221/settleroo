import React,{createContext,useContext,useEffect,useRef,useState} from 'react'
import {Link,useSearchParams} from 'react-router-dom'
import {MessageSquare,ArrowRight,RefreshCw,Lock,Users,ClipboardCheck} from 'lucide-react'
import {Dialog,Action} from '../../src/components/Controls'
import {authenticated} from './Auth'
import {topics,stages} from '../../research.mjs'

const FeedbackContext=createContext(null)
const format=time=>new Date(time).toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'})
const consentText='I’m happy for the founder to email me at my verified sign-in address about a 20-minute Settleroo research interview.'
async function request(action,body={},admin=false){
  const response=await authenticated(admin?'/api/founder':'/api/feedback',{
    cache:'no-store',redirect:'error',...(action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body})}:{})})
  const result=await response.json()
  if(!response.ok)throw Error(result.error||'Please try again.')
  return result
}

export function FeedbackProvider({children,stage}){
  const [info,set]=useState(null),[topic,open]=useState(''),[error,fail]=useState(''),[busy,wait]=useState(false)
  const latest=useRef(0)
  async function send(action,body){
    const n=++latest.current
    wait(true);fail('')
    try{
      const result=await request(action,body)
      if(n===latest.current){set(result);return true}
    }catch(e){if(n===latest.current)fail(e.message)}
    finally{if(n===latest.current)wait(false)}
    return false
  }
  useEffect(()=>{send()},[])
  return <FeedbackContext.Provider value={{info,open,send,stage,busy,error}}>
    {children}
    {topic&&<Dialog title={topic==='general'?'Give feedback':'Quick question'} busy={busy} onClose={()=>{if(!busy){open('');fail('')}}}>
      <Survey topic={topic}/>
    </Dialog>}
  </FeedbackContext.Provider>
}

export function FeedbackNav(){
 const {info,open,error,send}=useContext(FeedbackContext)
 if(!info&&error)return <button className="quiet" onClick={()=>send()}>Retry feedback connection</button>
 return <>{info?.founder&&<Link className="quiet" to="/founder">Founder dashboard</Link>}
   {info?.enrolled&&<button className="quiet" onClick={()=>open('general')}><MessageSquare size={16}/> Give feedback</button>}</>
}

export function Prompt({topic}){
 const {info,open,send,error,busy}=useContext(FeedbackContext)
 if(!info?.enrolled||info.dismissed.includes(topic))return null
 return <aside className="ask">
   <div><small>Optional feedback</small><b>{topics[topic][0]}</b></div>
   <div className="tools"><button className="quiet" disabled={busy} onClick={()=>open(topic)}>Answer <ArrowRight size={15}/></button>
   <button className="quiet" disabled={busy} onClick={()=>send('skip',{topic})}>Skip</button></div>
   {error&&<small role="alert">{error}</small>}
 </aside>
}

export function ContactChoice(){
 const {info,send,error,busy}=useContext(FeedbackContext)
 const [ok,choose]=useState(false),[note,tell]=useState('')
 if(!info?.enrolled)return null
 async function change(){
   const active=info.consented
   if(await send(active?'withdraw':'optin',active?{}:{consent:true})){
     choose(false);tell(active?'Permission withdrawn. Your email is off the volunteer list.':'You’re on the volunteer list. No invitation has been sent.')
   }
 }
 return <section className="panel column"><h2>Research interviews</h2>
  {info.consented?<p>You’ve agreed to be contacted at your sign-in email about a 20-minute interview. You can withdraw at any time.</p>:
  <label className="check"><input type="checkbox" checked={ok} onChange={e=>choose(e.target.checked)}/>{consentText}</label>}
  <small>Optional. Contact permission is separate from your feedback. Withdrawing removes your address from the founder’s list.</small>
  <Action disabled={busy||(!ok&&!info.consented)} onClick={change}>{info.consented?'Withdraw permission':'Volunteer for an interview'}</Action>
  {note&&<p role="status">{note}</p>}{error&&<p role="alert">{error}</p>}
 </section>
}

function Survey({topic}){
 const {info,send,stage,open,error,busy}=useContext(FeedbackContext)
 const [answer,pick]=useState(null),[rating,rate]=useState(null),[message,write]=useState(''),[consent,opt]=useState(false),[done,finish]=useState(false)
 const [question,options]=topics[topic]
 if(done)return <div className="column"><p className="notice" role="status">Thank you. Your feedback has been saved.</p>
   {consent&&<p>You’ve volunteered for a research interview. Manage permission under Account.</p>}
   <Action variant="primary" onClick={()=>open('')}>Done</Action></div>
 const rated=topic==='general'||topic==='statement'
 return <div className="column survey">
  <fieldset disabled={busy} className="column"><legend>{question}</legend>
    {!!options.length&&<div className="answers">{options.map(v=><button key={v} aria-pressed={v===answer} onClick={()=>pick(answer===v?null:v)}>{v}</button>)}</div>}
    {rated&&<div><div className="rating">{[1,2,3,4,5].map(v=><button aria-pressed={rating===v} key={v} onClick={()=>rate(rating===v?null:v)}>{v}</button>)}</div>
     <div className="spread"><small>Very difficult</small><small>Very easy</small></div></div>}
    <label>{rating&&rating<=2?'What got in the way?':rating===3?'What was missing?':rating?'What helped most?':'What would you like us to know?'}
    <textarea className="input-field" rows={3} maxLength={700} value={message} onChange={e=>write(e.target.value)} placeholder="Optional · Leave out names, addresses, links and bill details."/></label>
    <small>The founder sees your answer, the screen name and date. Feedback is linked to your beta account until workspace deletion. Interview emails stay in a separate list. No bill or resident data is attached.</small>
    {info.consented?<small>Already a volunteer. You can withdraw under Account.</small>:<label className="check"><input type="checkbox" checked={consent} onChange={e=>opt(e.target.checked)}/>{consentText} Withdraw anytime under Account.</label>}
    {error&&<p role="alert" className="warning">{error}</p>}
    <div className="tools"><Action variant="primary" disabled={!(message.trim()||answer||rating)} onClick={async()=>{
      if(await send('submit',{topic,stage:topic==='welcome'?'welcome':topic==='import'?'bill':stage,rating,message,answer,consent}))finish(true)
    }}>{busy?'Saving…':'Submit feedback'}</Action><button className="quiet" onClick={()=>open('')}>Cancel</button></div>
  </fieldset></div>
}

const steps=['Invitations activated','Workspaces created','Home saved','Residents added','Shared bills added','Statements created','Receipt confirmed']
export function Founder(){
 const [data,set]=useState(null),[error,fail]=useState(''),[busy,wait]=useState(false)
 const [params,changeView]=useSearchParams()
 const view=params.get('view')
 const tab=view==='interviews'?'Interviews':view==='setup'?'Setup progress':'Inbox'
 const [filter,pick]=useState('all'),[onlyNew,toggle]=useState(false)
 const version=useRef(0)
 async function load(change){
   const n=++version.current
   wait(true);fail('')
   try{const d=await request(change?'review':null,change,true);if(n===version.current)set(d)}
   catch(e){if(n===version.current){fail(e.message);set(null)}}
   finally{if(n===version.current)wait(false)}
 }
 useEffect(()=>{
   load()
   const visible=()=>{if(document.hidden){version.current++;set(null)}else load()}
   document.addEventListener('visibilitychange',visible)
   const timer=setInterval(()=>{if(tab==='Interviews'&&!document.hidden)load()},60000)
   return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',visible)}
 },[tab])
 const rows=data?.entries.filter(e=>(filter==='all'||filter===e.topic)&&(!onlyNew||!e.reviewed))||[]
 const ratings=data?.entries.filter(e=>e.topic==='statement'&&e.rating)||[]
 const average=ratings.length?(ratings.reduce((s,e)=>s+e.rating,0)/ratings.length).toFixed(1)+' / 5':'—'
 return <div className="column founder">
  <div className="spread"><div><p className="eyebrow"><Lock size={14}/> Private · Founder access</p><h1>Founder dashboard</h1></div>
  <Action icon={RefreshCw} disabled={busy} onClick={()=>load()}>Refresh</Action></div>
  <nav className="founder-tabs" aria-label="Founder dashboard">
    {process.env.SETTLEROO_COMBINED==='yes'&&<a href="/operator">Overview</a>}
    {[['Inbox','','Feedback inbox'],['Setup progress','setup','Setup progress'],['Interviews','interviews','Interviews']].map(([t,id,label])=>
      <button key={t} aria-current={tab===t?'page':undefined} onClick={()=>changeView(id?{view:id}:{})}>{label}</button>)}
  </nav>
  {error?<div className="warning" role="alert">{error} <Link to="/practice">Return to homes</Link></div>:!data?<p role="status">Checking access…</p>:<>
   <div className="metrics">{[['Practice workspaces',data.counts[1]],['Responses',data.total],['Statement ease',average],['Volunteers',data.volunteers.length]].map(([title,v])=><div key={title}><small>{title}</small><strong>{v}</strong></div>)}</div>

   {tab==='Inbox'?<section className="panel column">
    <div className="spread"><h2>Feedback inbox</h2><div className="tools">
      <select className="input-field" aria-label="Filter by question" value={filter} onChange={e=>pick(e.target.value)}><option value="all">All questions</option>
      {Object.entries(topics).map(([key,[title]])=><option value={key} key={key}>{title}</option>)}</select>
      <label className="check"><input type="checkbox" checked={onlyNew} onChange={e=>toggle(e.target.checked)}/>Unreviewed only</label></div></div>
    <small>Latest {data.entries.length} responses · Statement ease uses {ratings.length} first-statement ratings in this list.</small>
    {!rows.length&&<div className="notice">No matching responses. New feedback appears here after a landlord submits it.</div>}
    {rows.map(r=><article key={r.id} className="blockline"><div className="spread"><small>{format(r.created)} · {stages[r.stage]} {r.reviewed?'· Reviewed':'· New'}</small>
      <button className="quiet" disabled={busy} onClick={()=>load({id:r.id,reviewed:!r.reviewed})}><ClipboardCheck size={16}/>{r.reviewed?'Mark unread':'Mark reviewed'}</button></div>
      <b>{topics[r.topic][0]}</b><p>{[r.answer,r.rating&&r.rating+' / 5'].filter(Boolean).join(' · ')}</p><p className="response">{r.message}</p></article>)}
    </section>:tab==='Interviews'?<section className="panel column"><h2><Users size={20}/> Interview volunteers</h2>
      <small>Refresh before contacting someone. This view also refreshes every minute. Permission is for a research interview only. This list is separate from responses. No invitations are sent here.</small>
      {!data.volunteers.length&&<p className="notice">No active volunteers.</p>}
      {data.volunteers.map(v=><div key={v.email} className="spread blockline"><b>{v.email}</b><small>Opted in {format(v.since)}</small></div>)}</section>:
    <section className="panel column"><h2>Where landlords are in setup</h2>
    <small>Current counts of enrolled beta accounts. Each account counts once per milestone. Expense-only homes can stop after setup. The public demo is excluded.</small>
    {data.counts.map((v,i)=><div key={steps[i]}><div className="spread"><b>{steps[i]}</b><b>{v} / {data.counts[0]}</b></div><div className="meter"><span style={{width:(100*v/Math.max(1,data.counts[0]))+'%'}}/></div></div>)}</section>}
   </>}
 </div>
}
export function useFeedback(){return useContext(FeedbackContext)}
