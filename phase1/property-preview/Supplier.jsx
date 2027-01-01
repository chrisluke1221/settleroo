import React,{useState,useRef,useContext,useEffect} from 'react'
import {Inbox,Upload} from 'lucide-react'
import {Panel,Workspace} from './controls'
import {readMessage} from '../scripts/design/message.mjs'
import {readUtilityFile} from '../scripts/design/readUtilityFile'
import {pdfCharge,statementAmount} from '../scripts/design/charges.mjs'
import {allocation} from '../scripts/design/flow.mjs'
import {suggestDeadline} from '../scripts/design/local/utilityDeadline'
import {currency} from './tenancy.mjs'

function blank(property){
  return {property,supplier:'',billType:'',periodStart:'',periodEnd:'',directDebitDate:'',providerDueDate:'',amount:'',dueDate:null}
}
export default function Supplier({propertyId,data,openStatements}){
  const {simulate,source,inbox}=useContext(Workspace)
  const [pending,queue]=useState([]),[open,show]=useState(false),[review,pick]=useState(null)
  const [error,fail]=useState(''),[busy,loading]=useState(''),[preview,split]=useState(null)
  const [ready,finish]=useState(null)
  const task=useRef()
  useEffect(()=>()=>task.current?.abort(),[])
  const item=pending.find(x=>x.id===review)
  const form=item?.form
  const rule=form?.directDebitDate?{utility_due_rule:'before_debit',utility_due_days:5}:{utility_due_rule:'payment'}
  function close(){show(false);pick(null);fail('');split(null)}
  function add(entry){
    const id=crypto.randomUUID()
    queue(rows=>[...rows,{id,...entry}]);pick(id);fail('');split(null);finish(null)
  }
  async function receive(file){
    if(!file||task.current)return
    const ctrl=new AbortController()
    task.current=ctrl
    loading('Reading locally…');fail('')
    try{
      if(file.size>12*1024*1024)throw Error('size')
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))).join('-')
      if(pending.some(r=>r.digest===digest)||source.bills.some(b=>b.digest===digest))throw Error('repeat')
      const email=/\.eml$/i.test(file.name)
      const result=await (email?readMessage:readUtilityFile)(file,ctrl.signal,loading)
      if(ctrl.signal.aborted)return
      const flags=result.warnings
      const amount=statementAmount({flags,fields:result.fields,provider:result.provider,suggestion:result.candidate,
        pdfCharge:result.image?'':pdfCharge(result.hits,!email)})
      add({digest,flags,hits:result.hits,form:{...blank(propertyId),...result.fields,supplier:result.provider||'',amount}})
    }catch(e){
      if(!ctrl.signal.aborted)fail(e.message==='repeat'?'Already received. Check the inbox or statements.':e.message==='size'?'File too large. Check the size limits.':'Could not read this bill. Try a PDF or enter it manually.')
    }finally{task.current=null;if(!ctrl.signal.aborted)loading('')}
  }
  function field(key){
    return {value:form[key]??'',onChange:e=>{
      const value=e.target.value
      queue(rows=>rows.map(r=>r===item?{...r,form:{...r.form,[key]:value}}:r));fail('')
    }}
  }
  function inspect(e){
    e.preventDefault()
    const place=data.properties.find(p=>p.id===form.property)
    if(!place)return fail('Select the supply property.')
    if(place.people.some(t=>t.status==='former'&&!t.move_out_date&&t.move_in_date<=form.periodEnd))
      return fail('Check missing move-out dates on this property before splitting.')
    if([...inbox.values()].some(m=>m.property===place.id&&m.month===form.periodEnd.slice(0,7)))
      return fail('A statement for this month has already been simulated. Review before reissuing.')
    const result=allocation(form,{...source,properties:source.properties.map(p=>({...p,code:p.id}))},{[place.id]:rule},data.asOf)
    if(result.error)return fail(result.error.replace('Completed','Bills'))
    fail('');split(result)
  }
  function approve(){
    const id=crypto.randomUUID()
    const next={...preview.bill,id,status:'issued',total_amount:preview.cents/100,supplier:form.supplier.trim(),digest:item.digest,local:true}
    const shares=preview.shares.map(s=>({...s,id:crypto.randomUUID(),bill_id:id,status:'pending',amount_paid:0,created_at:data.asOf+'T01:00:00Z'}))
    simulate(s=>({...s,bills:[...s.bills,next],bill_splits:[...s.bill_splits,...shares]}))
    finish({property:form.property,month:form.periodEnd.slice(0,7),label:preview.place.name})
    queue(rows=>rows.filter(x=>x!==item));pick(null);split(null)
  }
  return <>
    <button className="btn-primary" onClick={()=>show(true)}><Inbox/>Supplier inbox{pending.length?' · '+pending.length:''}</button>
    {open&&<Panel title={preview?'Review shares':item?'Check bill details':'Supplier inbox'} close={close} busy={!!busy}>
      {!item?<div className="editor">
        {ready&&<div className="confirm" role="status">Added to {ready.label} · {ready.month}. Add another bill or check your combined statement.
          <button onClick={()=>{openStatements(ready.property,ready.month);close()}}>Review statements →</button></div>}
        {pending.map(x=><button key={x.id} disabled={!!busy} className="bar pick" onClick={()=>{pick(x.id);fail('')}}>
          {x.form.supplier||'Check supplier'} · {x.form.billType||'Utility'} <span>Review →</span></button>)}
        <p>Test copy only. Import a downloaded email or bill here. Automatic forwarding is disconnected. Drafts reset on refresh.</p>
        <label><span><Upload/> Import a bill</span><input type="file" disabled={!!busy} accept=".eml,.pdf,.png,.jpg,.jpeg,.heic" onChange={e=>{receive(e.target.files[0]);e.target.value=''}}/></label>
        <small>Gmail → More → Download message. Up to 10 MiB for email, 5 MiB for PDF, 12 MiB for images. Files stay in this browser.</small>
        <button disabled={!!busy} className="btn-secondary" onClick={()=>add({form:blank(propertyId),flags:[],hits:[]})}>Enter manually</button>
        {busy&&<p role="status">{busy}</p>}
      </div>:preview?<div className="editor">
        <h3>{preview.place.name} · {form.supplier} · {form.billType}</h3>
        <p>{form.periodStart} – {form.periodEnd} · Due {preview.deadline}</p>
        <small>{form.billType==='internet'?'Equal share per person':'Weighted by days of occupancy and people per room'}</small>
        {preview.shares.map(r=><div key={r.tenant_id} className="bar note"><span>{r.tenant_name} · {r.room}</span><b>{currency(Math.round(r.owed_amount*100))}</b></div>)}
        <b>Current charges · {currency(preview.cents)}</b>
        <button className="btn-primary" onClick={approve}>Add to test statement</button><button onClick={()=>split(null)}>Edit details</button>
      </div>:<form className="editor" onSubmit={inspect}>
        <p>{form.amount?'Suggested fields · verify against the original':'Manual check required · verify current charges'}</p>
        {item.flags.map(f=><small key={f} className="caution">{f}</small>)}
        {!!item.hits.length&&<details><summary>Statement figures</summary>{item.hits.map((r,i)=><small key={i}>{r.label} · {currency(r.cents)}</small>)}</details>}
        <label>Supply property<select required {...field('property')}><option value="">Choose property</option>{data.properties.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <small>{data.properties.find(p=>p.id===form.property)?.address}</small>
        <label>Supplier<input required maxLength={100} {...field('supplier')}/></label>
        <label>Utility<select required {...field('billType')}><option value="">Choose utility</option>{['electricity','gas','water','internet','other'].map(t=><option key={t}>{t}</option>)}</select></label>
        <label>Current charges (AUD)<input required inputMode="decimal" {...field('amount')}/></label>
        <label>Period start<input type="date" required {...field('periodStart')}/></label>
        <label>Period end<input type="date" required {...field('periodEnd')}/></label>
        <label>Direct debit<input type="date" {...field('directDebitDate')}/></label>
        <label>Provider due<input type="date" {...field('providerDueDate')}/></label>
        <label>Tenant deadline<input type="date" required {...field('dueDate')} value={form.dueDate??suggestDeadline(rule,form)}/></label>
        <small>{form.dueDate!==null?'Custom deadline':form.directDebitDate?'Five days before debit':'Same as provider due date'}</small>
        <button className="btn-primary">Preview split</button>
        <button type="button" onClick={()=>{pick(null);fail('')}}>Review later</button>
        <button type="button" onClick={()=>{queue(rows=>rows.filter(r=>r!==item));pick(null);fail('')}}>Discard draft</button>
      </form>}
      {error&&<p role="alert" className="warning">{error}</p>}
    </Panel>}
  </>
}
