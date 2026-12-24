import React,{useState} from 'react'
import {Link,useParams} from 'react-router-dom'
import {Zap,Flame,Wifi,Droplet,FileText,CheckCircle,Mail} from 'lucide-react'
import {Action} from '../../src/components/Controls'
import Money from '../../src/components/Money'
import {displayDate as date} from '../../src/lib/portfolio'
import {useDemo} from './demo'
import {localDay} from './local/cycles.mjs'
import {title,cents,outstanding,total,readyLines,bundle,issue,applyReceipt,linked,practice} from './statements.mjs'

const period=b=>b.billing_period_start?date(b.billing_period_start)+' – '+date(b.billing_period_end):'Period unavailable'
const label=b=>title(b.bill_type)+(b.supplier?' · '+b.supplier:'')
const types=lines=>[...new Set(lines.map(l=>title(l.b.bill_type)))].join(' + ')
const amount=s=>cents(s.owed_amount)
const summary=lines=>lines.length===1?label(lines[0].b):types(lines)
function Mark({b}){
  const Icon={electricity:Zap,gas:Flame,internet:Wifi,water:Droplet}[b.bill_type]||FileText
  return <span className={'tile '+b.bill_type}><Icon aria-hidden="true" size={20}/></span>
}
function Proof({account,b,edit=false,onChange}){
  const proof=account.proofs[b.id]
  const set=v=>{account.setProof(b.id,v);onChange?.()}
  const [error,fail]=useState('')
  function pick(e){
    const file=e.target.files?.[0]
    if(!file)return
    e.target.value=''
    if(!['image/jpeg','image/png'].includes(file.type)||file.size>6*1024*1024||!file.size)return fail('Choose a JPG or PNG up to 6 MB.')
    fail('');set({url:URL.createObjectURL(file),verified:false,loaded:false})
  }
  const visible=proof&&(edit||proof.verified)
  if(!edit&&!visible&&!b.example)return <p className="source-note">Supplier image unavailable. Check with your manager for a copy.</p>
  return <details className="source-box">
    <summary>{edit?(proof?.verified?'Screenshot approved for preview':'Add or review supplier screenshot'):visible?'View supplier screenshot':'View fictional bill example'}</summary>
    {edit&&<div className="stack">
      <p>Choose a pre-redacted test screenshot. Leave the supplier, supply address, billing dates and current charge visible. Hide names, account numbers, payment codes and bank details.</p>
      <p>For this tab only. Reloading clears images. No file is uploaded or emailed. A bill alone does not prove payment.</p>
      <label>Screenshot for {label(b)}<input className="source-file" type="file" accept="image/png,image/jpeg" onChange={pick}/></label>
      {error&&<p className="caution" role="alert">{error}</p>}
    </div>}
    {visible?<div className="stack">
      <img className="source-image" src={proof.url} alt={'Supplier screenshot for '+label(b)} onLoad={()=>{if(edit&&!proof.loaded)set({...proof,loaded:true})}}
        onError={()=>{if(edit){set(null);fail('Cannot open this image. Try another screenshot.')}}}/>
      {edit&&<><label className="check"><input type="checkbox" disabled={!proof.loaded} checked={proof.verified}
        onChange={e=>set({...proof,verified:e.target.checked})}/>I checked the address, amount and dates and removed private details. Show this image to tenants on this bill.</label>
        <button className="back" onClick={()=>set(null)}>Remove screenshot</button></>}
    </div>:!edit&&b.example?<div className="source-example">
      <p>Fictional example · No original attached</p>
      <h3>{b.supplier}</h3><b>{title(b.bill_type)} bill</b>
      <p>Supply address<br/><strong>{b.address}</strong></p>
      <p>Billing period<br/><strong>{period(b)}</strong></p>
      <div className="spread"><b>Current charges</b><Money cents={b.totalCents}/></div>
    </div>:null}
  </details>
}
function Line({line,account,manager}){
  const {s,b}=line
  const all=account.billSplits.filter(x=>x.bill_id===b.id)
  const days=all.reduce((a,x)=>a+(x.person_days||0),0)
  const paid=amount(s)-outstanding(s)
  return <article className="utility-line">
    <div className="statement-line"><Mark b={b}/><div><h3>{title(b.bill_type)}</h3><p>{b.supplier||'Supplier unavailable'}</p></div>
      <div className="line-price"><Money cents={outstanding(s)}/><small>{outstanding(s)?'Remaining':'Settled'}</small></div></div>
    <p>{period(b)}</p>
    <p>Due {date(b.due_date)} · Your share <Money cents={amount(s)}/>{paid>0&&<> · Confirmed <Money cents={paid}/></>}</p>
    {b.billing_period_start&&<details className="math"><summary>How your share was calculated</summary>
      <p>Household charge <Money cents={b.totalCents??all.reduce((n,x)=>n+amount(x),0)}/></p>
      {b.bill_type==='internet'?<p>Equal per person. Your share covers {s.number_of_occupants} of {days} people.</p>:<>
        <p>Your dates · {date(s.occupancy_start)} – {date(s.occupancy_end)}</p>
        <p>{s.occupancy_days} days × {s.number_of_occupants} occupant(s) = {s.person_days} of {days} person-days.</p>
      </>}
      <p>{s.percentage}% of the household charge, rounded to cents.</p>
    </details>}
    <Proof account={account} b={b} edit={manager}/>
  </article>
}
export function Statement({account,lines,back,draft=false,guided=false}){
  const [tab,setTab]=useState(draft?'email':lines.some(l=>l.s.reported)?'manager':!total(lines)?'bill':'email')
  const [value,input]=useState(''),[note,tell]=useState('')
  if(!lines.length)return <section className="portfolio">{back}<p>Charge unavailable.</p></section>
  const {s,b}=lines[0],place=account.properties.find(p=>p.id===b.property_id)
  const person=account.tenants.find(t=>t.id===s.tenant_id&&t.property_id===b.property_id)
  if(!person||!place)return <section className="portfolio">{back}<p>Check the property and tenant.</p></section>
  const due=total(lines),paid=total(lines,amount)-due
  const reported=lines.some(x=>x.s.reported)
  const payee=b.payee,ref=s.statement||s.reference||'TEST-'+s.id
  const dueDates=[...new Set(lines.filter(x=>outstanding(x.s)).map(x=>x.b.due_date))].sort()
  const next=dueDates[0],nextAmount=total(lines.filter(x=>x.b.due_date===next))
  const description=summary(lines)
  const current=tab==='manager'&&due?applyReceipt(lines,value):null
  const mode=k=>{setTab(k);tell('');input('');if(guided)window.scrollTo(0,0)}
  function record(){
    if(!current)return tell('Enter a positive amount up to the remaining balance, using at most two decimal places.')
    account.changeShares(current);mode('bill');tell('Payment recorded in the test workspace.')
  }
  const pendingProof=lines.some(({b})=>account.proofs[b.id]&&!account.proofs[b.id].verified)
  const detail=<div className="statement-lines">{lines.map(l=><Line key={l.s.id} line={l} account={account} manager={tab==='manager'}/>)}</div>
  return <section className="portfolio guide homes statement"><div className="charge-sim stack">
    {back}
    {guided&&<div className="guide-note" role="status">{!due?'Payment confirmed. Return to the household to check the other balance.':
      tab==='email'?'Open the statement to see exactly what this resident sees.':
      tab==='manager'?(due>=10000?'Enter a sample receipt of $100, or use the remaining balance. Check how the payment is applied below.':'Use the remaining balance or enter a smaller sample receipt. Check how the payment is applied below.'):
      reported?'Switch to Manager view. A reported transfer still needs confirmation.':paid?'Check the remaining amount, then return to the household.':'Open a calculation or a fictional bill below. Then choose Report transfer.'}</div>}
    {!guided&&<p className="guide-note">{draft?'Draft preview. Return to the builder to simulate delivery.':'Simulation only. No emails are sent and no money moves.'}</p>}
    <div className="tools">{[['email','Email'],['bill','Tenant view'],...draft?[]:[['manager','Manager view']]].map(([k,name])=>
      <Action key={k} variant={tab===k?'primary':'secondary'} aria-pressed={tab===k} onClick={()=>mode(k)}>{name}</Action>)}</div>
    {note&&<div className="guide-note" role="status">{note}</div>}
    <div className="card stack statement-sheet">
      <div><p className="sheet-label">{tab==='email'?'Email preview':tab==='bill'?'Tenant statement':'Confirm payment'} · {person.name}</p>
        <h1>{due?description:'Payment receipt'}</h1>
        {!due&&<h2>{description}</h2>}
        <p className="supply">{b.address||place.address}</p>
        {lines.length===1&&<p>{period(b)}</p>}
      </div>
      {tab==='email'&&<div className="home-line">To · {person.email||'No email on file'}<br/>Subject · {description} · {due?'Balance for '+(b.propertyName||place.name):'Payment received'}</div>}
      <div className="home-summary">
        <p>{due?'Total remaining':'Balance remaining'}{dueDates.length===1&&' · Due '+date(next)}</p>
        <strong className="home-balance"><Money cents={due}/></strong>
        {dueDates.length>1&&<p><b><Money cents={nextAmount}/> due {date(next)}</b> · Later dates below</p>}
        <p>Original <Money cents={due+paid}/> · Confirmed <Money cents={paid}/></p>
        {reported&&due>0&&<p className="guide-note">Transfer reported. Awaiting manager confirmation.</p>}
      </div>
      {tab==='email'?<>
        <p>Hi {person.name}, {due?'here is your itemised balance. Open your statement to check each bill and the payment details.':'your payment has been confirmed. Thank you.'}</p>
        {lines.map(({s,b})=><div className="spread home-line" key={s.id}><div><b>{label(b)}</b><small>{period(b)} · Due {date(b.due_date)}</small></div><Money cents={outstanding(s)}/></div>)}
        <div className="tools">{!draft&&!s.email_sent_at&&due>0&&<Action icon={Mail} disabled={!person.email||pendingProof} onClick={()=>{account.sendBillEmail(s.id);tell('Email simulated. No message was sent.')}}>Simulate send</Action>}
          {s.email_sent_at&&<span className="stage ready">Email simulated</span>}
          <Action variant="primary" onClick={()=>mode('bill')}>Open tenant bill</Action></div>
        {pendingProof&&!draft&&<p className="caution">Check or remove the pending screenshot in Manager view.</p>}
        {!person.email&&!draft&&<Link className="back" to={'/properties/'+place.id+'/tenants/'+person.id}>Add tenant email</Link>}
      </>:<>
        {detail}
        {due>0&&<div className="home-line"><h2>PayID</h2>{payee?<><b>{payee.name}</b><p>{payee.value}</p>
          <small>Sample payment details only. No transfer required.</small></>:<p>No PayID attached. Check with your property manager.</p>}</div>}
        <p>Reference · <b>{draft?'Assigned on issue':ref}</b></p>
        {!draft&&due>0&&tab==='bill'&&!reported&&<Action variant="primary" onClick={()=>{
          account.changeShares(new Map(lines.filter(x=>outstanding(x.s)).map(l=>[l.s.id,{reported:true}])));if(guided)window.scrollTo(0,0);tell('Reported only. Switch to Manager view to confirm receipt.')
        }}>Report transfer</Action>}
        {due>0&&tab==='manager'&&<>
          <p>Enter only the new amount received. A tenant report alone does not change the balance.</p>
          <label>New amount received (AUD)<input className="input-field" inputMode="decimal" value={value} onChange={e=>{input(e.target.value);tell('')}}/></label>
          {lines.length>1&&<div className="guide-note">Earliest deadline first. Ties follow period end, then utility name.
            {current&&lines.map(({s,b})=>{const change=current.get(s.id);return change&&<p key={s.id}>{label(b)} · <Money cents={cents(change.amount_paid)-cents(s.amount_paid)}/></p>})}</div>}
          <div className="tools"><Action onClick={()=>{input((due/100).toFixed(2));tell('')}}>Use remaining balance</Action>
            <Action variant="primary" onClick={record}>Confirm receipt</Action></div>
        </>}
        {!due&&<b className="inline-title"><CheckCircle size={18}/> Payment confirmed in full.</b>}
      </>}
    </div>
    {back}
  </div></section>
}
