import React,{useContext,useState} from 'react'
import {CalendarDays,ArrowRight} from 'lucide-react'
import {changeRequest} from './live.mjs'
import {Workspace,Panel} from './controls'
import {currency,showDate,currentRate,firstOpenDate,changeRate,periods,departure,receipt,dollars,closureBlock} from './tenancy.mjs'

function Review({t,mode,row,today,close}){
  const [saving,wait]=useState(false)
  const {simulate,demo,live,commit}=useContext(Workspace)
  const reported=row?.split.payment_reported_at
  const current=currentRate(t,today)
  const earliest=firstOpenDate(t,today)
  const [form,set]=useState({from:earliest,frequency:current?.frequency||'weekly',
    amount:row?(row.remaining/100).toFixed(2):current?(current.amount_cents/100).toFixed(2):'',day:''})
  const [step,review]=useState(null),[error,fail]=useState('')
  const [settled,confirm]=useState(false)
  const blocked=mode==='move-out'?closureBlock(t,today):''
  function quickClose(){
    if(blocked)return
    fail('')
    review({undated:true,apply:s=>({...s,tenants:s.tenants.map(r=>r.id===t.id?
      {...r,status:'former',move_out_date:null,closed_without_date_at:today+'T01:00:00Z'}:r)})})
  }
  const field=key=>({required:true,value:form[key],onChange:e=>{set({...form,[key]:e.target.value});fail('')}})
  async function submit(){
    if(saving||(step.undated&&(!settled||blocked)))return
    if(!live){simulate(step.apply);close();return}
    wait(true)
    try{
      if(step.undated)await commit('close_settled',{tenant:t.id,property:t.property_id,version:t.updated_at,confirmed:true,settled})
      else await commit(reported?'review_report':'tenancy',
        changeRequest(t,step.dismiss?'dismiss':mode,row,form,step.dismiss||mode==='move-out'?undefined:dollars(form.amount)))
      close()
    }catch{fail('Save unconfirmed. Refresh before retrying.')}
    finally{wait(false)}
  }
  function prepare(e){
    e.preventDefault()
    try{
      if(row){
        const patch=receipt(row,form.amount,form.day,today)
        review({apply:s=>({...s,bill_splits:s.bill_splits.map(r=>r.id===row.split.id?{...r,...patch,payment_reported_at:null}:r)}),
          text:currency(dollars(form.amount))+' received on '+showDate(form.day)+' · '+currency(row.remaining-dollars(form.amount))+' remaining on this period.'})
      }else if(mode==='schedule'){
        const rates=changeRate(t,today,form)
        const next=periods(rates,form.from,t.move_out_date)
        review({apply:s=>({...s,rent_rates:s.rent_rates.filter(r=>r.tenant_id!==t.id).concat(rates)}),
          text:currency(dollars(form.amount))+' per week · billed '+form.frequency+' from '+showDate(form.from),next})
      }else{
        const {rates,affected}=departure(t,form.day,today)
        review({apply:s=>({...s,tenants:s.tenants.map(r=>r.id===t.id?{...r,status:'former',move_out_date:form.day}:r),
          rent_rates:s.rent_rates.filter(r=>r.tenant_id!==t.id).concat(rates)}),
          text:'Last day '+showDate(form.day)+'. Rent ends on that day. '+currency(t.outstanding)+' stays on the ledger until reconciled.',affected})
      }
    }catch(err){fail(err.message)}
  }
  return <Panel busy={saving} title={step?.undated?'Close without a date':reported?'Review reported transfer':row?'Record rent payment':mode==='schedule'?'Change rent schedule':'Record move-out'} close={close}>
    <p>{t.name} · {t.property.name} · {t.room}</p>
    {row&&<div className="note"><b>{row.bill.bill_type} · {showDate(row.bill.billing_period_start)} – {showDate(row.bill.billing_period_end)}</b>
      <small>{currency(row.owed)} original · {currency(row.owed-row.remaining)} paid · {currency(row.remaining)} left</small></div>}
    {!step?<form className="editor" onSubmit={prepare}>
      {mode==='schedule'?<>
        <label>Weekly rent (AUD)<input inputMode="decimal" {...field('amount')}/></label>
        <label>Billing frequency<select {...field('frequency')}><option value="weekly">Weekly</option><option value="fortnightly">Fortnightly</option><option value="monthly">Monthly</option></select></label>
        <label>Start on<input type="date" min={earliest} {...field('from')}/></label>
        <small>Earliest unbilled date · {showDate(earliest)}. Monthly rent uses the days covered in each calendar month.</small>
      </>:row?<>
        {reported&&<p className="confirm">Check your bank account before confirming. Only enter the amount you received for this bill.</p>}
        <label>New payment received (AUD)<input inputMode="decimal" {...field('amount')}/></label>
        <label>Date received<input type="date" max={today} {...field('day')}/></label>
        <button type="button" onClick={()=>set({...form,day:today})}>Use today’s date</button>
        <small>Enter this transfer only. Previous payments are already included.</small>
      </>:<>
        <label>Last day in the property<input type="date" min={t.move_in_date} max={today} {...field('day')}/></label>
        <small>This is the final occupied day, including any part of that day. We’ll keep all recorded bills.</small>
      </>}
      {error&&<p className="warning" role="alert">{error}</p>}
      <button className="btn-primary">Review {mode==='schedule'?'schedule':row?'payment':'move-out'} <ArrowRight/></button>
      {mode==='move-out'&&(blocked?<small>{blocked}</small>:
        <button className="btn-secondary" type="button" onClick={quickClose}>I don’t know the move-out date</button>)}
      {reported&&<button type="button" onClick={()=>{
        fail('')
        review({dismiss:true,text:'Dismiss this report? The balance stays at '+currency(row.remaining)+'. The tenant can report again and normal reminders may resume.',
          apply:s=>({...s,bill_splits:s.bill_splits.map(r=>r.id===row.split.id?{...r,payment_reported_at:null}:r)})})
      }}>I haven’t received this transfer</button>}
    </form>:step.undated?<div className="editor">
      <div className="confirm"><b>Outstanding balance · {currency(t.outstanding)}</b></div>
      <p>We’ll move {t.name} to Former tenants and keep their bill and payment history. The move-out date will stay blank.</p>
      <small>Rent stops. New bills will exclude this tenant, even for earlier periods. If a final bill is still coming, use the actual date instead.</small>
      <label className="approval"><input type="checkbox" checked={settled} disabled={saving} onChange={e=>confirm(e.target.checked)}/>
        I confirm this tenant has moved out and all rent and bills are settled.</label>
      {error&&<p role="alert" className="warning">{error}</p>}
      <div className="bar">
        <button disabled={saving} onClick={()=>{confirm(false);review(null)}}>Back</button>
        <button className="btn-primary" disabled={saving||!settled||!!error||!!blocked} onClick={submit}>
          {saving?'Closing…':live?'Close tenancy':'Close in test copy'}
        </button>
      </div>
    </div>:<div className="editor">
      <b>{step.text}</b>
      {step.next&&<div><small>Upcoming rent periods · estimate only</small>{step.next.map(p=><div key={p.start} className="bar note">
        <span>{showDate(p.start)} – {showDate(p.end)}</span><b>{currency(p.totalCents)}</b>
      </div>)}</div>}
      {!!step.affected?.length&&<div className="warning">Check {step.affected.length} existing charge(s) covering days after move-out. They won’t be changed.
        {step.affected.map(r=><small key={r.split.id}>{r.bill.bill_type} · through {showDate(r.bill.billing_period_end)}</small>)}</div>}
      {error&&<p role="alert" className="warning">{error}</p>}<div className="bar"><button disabled={saving} onClick={()=>review(null)}>Back</button>
        <button className="btn-primary" disabled={saving||!!error} onClick={submit}>{saving?'Saving…':live?(step.dismiss?'Dismiss report':reported?'Confirm receipt':'Confirm live update'):'Apply to test copy'}</button></div>
    </div>}
    {live?<small className="warning">Confirmation updates your live account. No email or transfer will be sent here.</small>:<small className="note">{demo?'Test only.':'This tests a temporary copy of your account.'} No live changes, transfers or emails.</small>}
  </Panel>
}

export function Payment({row,today}){
  const [open,show]=useState(false)
  const {demo,trial,simulate}=useContext(Workspace)
  const reported=row.split.payment_reported_at
  if((row.bill.bill_type!=='rent'&&!reported)||!row.remaining||row.forward||row.bill.warning||row.bill.needs_reissue)return null
  function sampleReport(){
    simulate(s=>({...s,bill_splits:s.bill_splits.map(r=>r.id===row.split.id?
      {...r,payment_reported_at:today+'T01:00:00Z'}:r)}))
  }
  return <div className="pay span">
    <button className="btn-secondary" onClick={()=>show(true)}>{reported?'Review transfer':'Record payment'}</button>
    {demo&&!trial&&!reported&&row.person.id==='Taylor'&&<button onClick={sampleReport}>Simulate tenant report</button>}
    {open&&<Review t={row.person} mode="payment" row={row} today={today} close={()=>show(false)}/>}</div>
}

export function Tenancy({t,today}){
  const {demo,trial,live}=useContext(Workspace)
  const [mode,show]=useState('')
  const rate=currentRate(t,today)
  const former=(t.tenancyStatus||t.status)==='former'||(t.move_out_date&&t.move_out_date<today)
  const planned=t.rates.find(r=>r.effective_from>today)
  const affected=t.move_out_date&&t.rows.some(r=>r.bill.billing_period_end>t.move_out_date)
  return <section className="card rent-plan">
    <div className="bar"><div><h2><CalendarDays/> Rent schedule</h2>
      <p>{t.closed_without_date_at?'Tenancy closed · Move-out date unknown':former?'Tenancy ended':rate?currency(rate.amount_cents)+' per week · billed '+rate.frequency:'No current rate'}</p>
      {!former&&planned&&<small>From {showDate(planned.effective_from)} · {currency(planned.amount_cents)} per week · {planned.frequency}</small>}
    </div><div className="tools">
      {!former&&<button className="btn-secondary" onClick={()=>show('schedule')}>Change schedule</button>}
      {!former&&<button onClick={()=>show('move-out')}>Record move-out</button>}
    </div></div>
    {affected&&<p className="warning">Review charges that extend past move-out before collecting.</p>}
    {!!t.rates.length&&<details className="note"><summary>Rent history and scheduled changes</summary>
      {t.rates.map(r=><div className="bar note" key={r.effective_from}><small>{showDate(r.effective_from)} – {r.effective_to?showDate(r.effective_to):former?'inactive':'ongoing'}</small><b>{currency(r.amount_cents)}/week · {r.frequency}</b></div>)}
    </details>}
    {!live&&(!demo||trial)&&<details className="note"><summary>How do I update my live records?</summary>
      <p>This preview tests rent, receipts and move-outs on a copy. In production use Record payment next to the correct rent period, or Edit tenant details for a move-out or a frequency change starting today.</p>
      <p>Opening production can generate rent and send scheduled emails. Occupancy edits can recalculate unlocked bills. Check your dates first.</p>
      <a href={'https://settleroo.netlify.app/properties/'+encodeURIComponent(t.property_id)+'/tenants/'+encodeURIComponent(t.id)} target="_blank" rel="noreferrer">Open live tenant record ↗</a>
    </details>}
    {mode&&<Review t={t} mode={mode} today={today} close={()=>show('')}/>}
  </section>
}
