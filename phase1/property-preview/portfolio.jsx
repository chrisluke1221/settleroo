import React,{useState} from 'react'
import {ArrowLeft,ArrowRight,ChevronRight,Building2,ShieldCheck,AlertCircle,Home,Flame,Zap,Wifi,Droplet,FileText} from 'lucide-react'
import Supplier from './Supplier'
import {Payment,Tenancy} from './Tenancy'
import {Draft,Edit,Workspace} from './controls'
import {sum,summary,days} from './model.mjs'

const money=n=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(n/100)
const date=d=>d?new Date(d+'T00:00Z').toLocaleDateString('en-AU',{month:'short',year:'numeric',day:'numeric',timeZone:'UTC'}):'No due date'
const monthName=m=>new Date(m+'-01T00:00Z').toLocaleDateString('en-AU',{month:'long',year:'numeric',timeZone:'UTC'})
const period=b=>date(b.billing_period_start)+' – '+date(b.billing_period_end)
const title=b=>b.bill_type[0].toUpperCase()+b.bill_type.slice(1)+(b.supplier?' · '+b.supplier:'')
const count=(n,word)=>n+' '+word+(n===1?'':'s')
const former=(t,asOf)=>(t.tenancyStatus||t.status)==='former'||(t.move_out_date&&t.move_out_date<asOf)
const timingText=t=>t.history.checked.length?t.history.late.length+' of '+t.history.checked.length:'Insufficient history'
function Badge({status}){
  const css=status==='Overdue'?'red':status==='Paid up'||status==='Paid'?'green':status==='Upcoming'?'blue':'neutral'
  return <span className={'badge '+css}>{status}</span>
}
function Icon({type}){
  const Item=({rent:Home,electricity:Zap,water:Droplet,internet:Wifi,gas:Flame})[type]||FileText
  return <i className={'icon '+type}><Item/></i>
}
function Totals({rows,asOf,filterBy}){
  const s=summary(rows)
  const tile=(label,total,note,choice)=>{
    const content=<><span>{label}{filterBy&&choice&&<ChevronRight/>}</span><strong>{money(total)}</strong><small>{note}</small></>
    return filterBy&&choice?<button onClick={()=>filterBy(choice)}>{content}</button>:<div>{content}</div>
  }
  return <section className="totals" aria-label="Outstanding amounts">
    {tile('Outstanding · AUD',s.outstanding,'All unpaid shares','Owing')}
    {tile('Overdue',s.overdue,count(new Set(rows.filter(r=>r.overdue).map(r=>r.person.id)).size,'tenant')+' past due','Overdue')}
    {tile('Due today or later',s.outstanding-s.overdue-s.undated,'From '+date(asOf),'Upcoming')}
    {tile('No due date',s.undated,'Timing unknown','No due date')}
  </section>
}
function Ledger({rows,asOf,statement=false}){
  if(!rows.length)return <p className="empty">No matching charges.</p>
  return <div>{rows.map(r=>{
    const b=r.bill
    const label=r.forward?'Carried forward':r.split.status==='paid'?'Paid':!r.remaining?'No balance':r.overdue?'Overdue':r.due?'Upcoming':'No due date'
    return <div key={r.split.id} className="record">
      <Icon type={b.bill_type}/>
      <div><b>{title(b)}</b><small>{period(b)}</small>
        <small>{r.due?'Due '+date(r.due):'No due date'}{r.overdue?' · '+count(days(r.due,asOf),'day')+' overdue':''}</small>
        {r.split.payment_reported_at&&<small className="caution">Transfer reported · Awaiting confirmation</small>}
        {r.paid&&<small>Marked paid {date(r.paid)}</small>}
        {r.carry>0&&<small>Includes {money(r.carry)} carried in</small>}
        {r.forward&&<small>Balance moved to another bill</small>}
        {(b.warning||b.needs_reissue)&&<small className="caution">Check this bill</small>}
      </div>
      <div className="right"><b>{money(r.remaining)} left</b><small>{money(r.owed)} original</small>
        {!r.forward&&r.remaining>0&&r.owed>r.remaining&&<small>{money(r.owed-r.remaining)} paid</small>}<Badge status={label}/></div>
      {!statement&&<Payment row={r} today={asOf}/>}
      {statement&&<details className="span"><summary>How the charge was split</summary>
        <p>Household bill {money(b.total)} · Your share {money(r.owed-r.carry)}{r.carry>0?' plus '+money(r.carry)+' from earlier bills':''}.</p>
        {r.split.occupancy_days!=null&&r.split.percentage!=null&&<p>{count(r.split.occupancy_days,'day')} · {count(r.split.number_of_occupants,'occupant')} · {r.split.percentage}% recorded share</p>}
      </details>}
    </div>
  })}</div>
}
function Who({people,open,asOf,filter,set,query,search}){
  const choices={
    'All':t=>!t.closed_without_date_at||t.outstanding>0||t.status==='Check bills'||!!query.trim(),
    'Reported transfers':t=>t.rows.some(r=>r.split.payment_reported_at),
    'Former tenants':t=>former(t,asOf),'Overdue':t=>t.overdue>0,'Owing':t=>t.outstanding>0,
    'Upcoming':t=>t.outstanding>t.overdue+t.undated,
    'Paid up':t=>t.status==='Paid up','No due date':t=>t.undated>0,
    'Repeat late':t=>t.history.late.length>=2,'No charges':t=>!t.rows.length
  }
  const focus=['Overdue','Upcoming','No due date'].includes(filter)
  const amount=t=>filter==='Overdue'?t.overdue:filter==='Upcoming'?t.outstanding-t.undated-t.overdue:filter==='No due date'?t.undated:t.outstanding
  const owing=people.filter(t=>t.outstanding)
  const pending=people.filter(choices['Reported transfers'])
  const result=people.filter(t=>choices[filter](t)&&[t.name,t.room,t.property.name,t.property.address].join(' ').toLowerCase().includes(query.toLowerCase().trim()))
  return <section className="card" id="balance-list">
    <div className="bar"><div><h2>Who owes me?</h2><small>{count(owing.length,'tenant')} with a balance · {count(people.filter(t=>t.status==='Paid up').length,'tenant')} paid up · {count(people.filter(t=>!t.rows.length).length,'tenant')} with no charges</small></div>
      <div className="tools"><input type="search" aria-label="Find tenant or property" placeholder="Tenant, room or property" value={query} onChange={e=>search(e.target.value)}/>
        <select aria-label="Payment status" value={filter} onChange={e=>set(e.target.value)}>
          {Object.entries(choices).map(([label,test])=><option key={label} value={label}>{label==='All'&&!query.trim()&&people.some(t=>t.closed_without_date_at)?'Overview':label} ({people.filter(test).length})</option>)}
        </select>
      </div>
    </div>
    {pending.length>0&&filter!=='Reported transfers'&&<div className="confirm bar">
      <b>{count(pending.length,'tenant')} awaiting payment review</b>
      <button onClick={()=>{set('Reported transfers');search('')}}>Review transfers <ChevronRight/></button>
    </div>}
    {people.length>0&&!query&&filter==='All'&&<p className="note">{people.some(t=>t.overdue)?'Overdue balances appear first.':people.some(t=>t.undated)?'No known overdue charges. Some balances have no due date.':owing.length?'Up to date on recorded deadlines. Remaining balances are due today or later.':people.some(t=>t.rows.length)?'No outstanding balance on recorded shares.':'No charges recorded yet.'}</p>}
    {(filter!=='All'||query)&&<div className="bar reset"><small>{count(result.length,'result')} · {filter} · {money(sum(result,amount))} in this list</small><button onClick={()=>{set('All');search('')}}>Clear filters</button></div>}
    <div className="who heading"><span>Tenant / property</span><span>Status</span><span>Marked late · 12 mo</span><span className="right">{focus?filter:'Outstanding'}</span><span/></div>
    {result.map(t=><button key={t.id} className="who pick" onClick={()=>open(t)}>
      <div><b>{t.name}</b>{former(t,asOf)&&<small>Former tenant</small>}<small>{t.property.name} · {t.room}</small></div>
      <div><Badge status={t.status}/>{choices['Reported transfers'](t)&&<small className="caution">Transfer reported</small>}{t.overdue>0?<small className="danger">{money(t.overdue)} overdue</small>:t.latest?<small>Due {date(t.latest)}</small>:null}
        {t.undated>0&&<small>{money(t.undated)} undated</small>}</div>
      <div className="history"><span className="mobile">Marked late · </span>{timingText(t)}</div>
      <div className="right"><b>{money(amount(t))}</b>{focus&&amount(t)!==t.outstanding&&<small>{money(t.outstanding)} total</small>}</div><ChevronRight/>
    </button>)}
    {filter==='All'&&!query&&people.some(t=>t.closed_without_date_at)&&
      <button onClick={()=>set('Former tenants')}>View former tenants <ChevronRight/></button>}
    {!result.length&&<p className="empty">No tenants match this view.</p>}
    <details className="note"><summary>How balances and late dates work</summary>
      <p>Owing includes overdue, upcoming and undated charges. Paid up means no open recorded shares. Check any bill warnings before relying on a zero balance. Choose Former tenants or search by name to see closed tenancies. Any remaining balance stays visible.</p>
      <p>Late dates count distinct due dates marked paid after the deadline, out of completed dates with reliable timing in the past 12 months. Two or more appear under Repeat late. Multiple bills due together count once. Open debts appear separately.</p>
      <p>Backfilled charges, transferred balances, flagged bills and missing dates are excluded from timing. Payment dates reflect when a payment was marked in Settleroo, which may differ from when the bank received it. Dates use Melbourne time.</p>
    </details>
  </section>
}
function Tenant({t,asOf,filter}){
  const [kind,set]=useState(['Owing','Upcoming','Overdue','No due date','Reported transfers'].includes(filter)?filter:'All')
  const h=t.history
  const rows=t.rows.filter(r=>{
    switch(kind){
      case 'Owing':return r.remaining>0
      case 'Upcoming':return r.remaining>0&&r.due&&!r.overdue
      case 'Overdue':return r.overdue
      case 'Reported transfers':return !!r.split.payment_reported_at
      case 'No due date':return r.remaining>0&&!r.due
      case 'Rent':return r.bill.bill_type==='rent'
      case 'Utilities':return r.bill.bill_type!=='rent'
      default:return true
    }
  })
  return <>
    <div className="bar"><div><h1>{t.name}</h1><p>{t.property.name} · {t.room} · {former(t,asOf)?'Former tenant':'Tenant'}</p>
      <small>Moved in {date(t.move_in_date)}{t.move_out_date?' · Moved out '+date(t.move_out_date):''}</small><Edit table="tenants" row={t}/></div>
      <div><Badge status={t.status}/><Draft person={t} asOf={asOf}/></div></div>
    <Totals rows={t.rows} asOf={asOf} filterBy={set}/>
    <Tenancy t={t} today={asOf}/>
    <article className="card"><h2>Payment history · last 12 months</h2>
      <p>{h.checked.length?<><b>{timingText(t)}</b> completed due dates marked paid late.</>:'No completed due dates with reliable timing.'} {count(h.open,'overdue date')} still open.</p>
      {!!h.late.length&&<p className="caution">{h.late.map(date).join(' · ')}</p>}
      <small>{count(h.excluded,'closed date')} excluded from timing · {count(h.missing,'undated charge')} across all history. Dates reflect when Settleroo recorded payment. Historical entries added after their deadline are excluded.</small>
    </article>
    {kind==='Reported transfers'&&!rows.length&&<div className="confirm bar" role="status">No more reports to review for this tenant.<button onClick={()=>set('All')}>Show all charges</button></div>}
    <section className="card"><div className="bar"><h2>{kind==='All'?'All charges':kind+' · '+money(sum(rows,r=>r.remaining))+' left'}</h2><select aria-label="Charges" value={kind} onChange={e=>set(e.target.value)}>
      {['All','Owing','Overdue','Upcoming','No due date','Reported transfers','Rent','Utilities'].map(k=><option key={k}>{k}</option>)}</select></div><Ledger {...{rows,asOf}}/></section>
  </>
}
function Bills({bills,heading,asOf}){
  return <section className="card"><h2>{heading}</h2>{!bills.length&&<p className="empty">No bills recorded.</p>}
    {bills.map(b=><details key={b.id} className="bill"><summary>
      <span className="record"><Icon type={b.bill_type}/><span><b>{title(b)}</b><small>{period(b)}</small><small>{b.due_date?'Due '+date(b.due_date):'No due date'}</small></span>
      <span className="right"><b>{money(b.total)}</b><small>{money(summary(b.rows).outstanding)} left</small></span></span>
      {b.warning||b.needs_reissue?<span className="caution">Check allocation or reissue status</span>:null}
      <span className="action">View shares</span></summary>
      {b.rows.length===0&&<p>No shares recorded.</p>}
      {b.rows.map(r=><div className="bar share" key={r.split.id}><b>{r.person.name}</b>
        <span>{money(r.owed)} charged · {r.forward?'Carried forward':money(r.remaining)+' left'}</span><Payment row={r} today={asOf}/></div>)}
    </details>)}
  </section>
}
function Statements({property,months,month,select,asOf}){
  const [selected,pick]=useState('')
  if(!months.length)return <section className="card">No utility bills on record yet.</section>
  const all=property.bills.filter(b=>b.month===month&&b.bill_type!=='rent')
  const groups=property.people.map(person=>({person,rows:person.rows.filter(r=>all.includes(r.bill))})).filter(g=>g.rows.length)
  const group=groups.find(g=>g.person.id===selected)||groups[0]
  return <>
    <div className="bar"><div><h2>Monthly utility statements</h2><small>Grouped by period end. Original deadlines apply. Rent stays separate.</small></div>
      <select aria-label="Statement month" value={month} onChange={e=>{select(e.target.value);pick('')}}>{months.map(m=><option key={m} value={m}>{monthName(m)}</option>)}</select></div>
    {!group?<div className="warning">No recorded shares for this month.</div>:<div className="split">
      <section className="card"><h2>Tenants</h2>
        {groups.map(g=><button className="bar pick" key={g.person.id} aria-pressed={group.person.id===g.person.id} onClick={()=>pick(g.person.id)}>
          <div><b>{g.person.name}</b><small>{g.person.room}</small></div><b>{money(summary(g.rows).outstanding)} left</b></button>)}
        <small className="note">Each tenant gets a separate statement. Review before sharing.</small>
      </section>
      <section className="card"><p className="eyebrow">Tenant preview · {monthName(month)}</p>
        <h2>{group.person.name} · {group.person.room}</h2><p>{property.address}</p>
        <div className="banner"><div><small>Remaining for these bills</small><strong>{money(summary(group.rows).outstanding)}</strong></div>
          <span>{count(group.rows.length,'utility charge')}</span></div>
        <Draft key={group.person.id+month} person={group.person} month={month} asOf={asOf}/>
        <Ledger rows={group.rows} asOf={asOf} statement/>
      </section>
    </div>}
  </>
}
export default function Portfolio({data,demo}){
  const {trial}=React.useContext(Workspace)
  const [propertyId,setProperty]=useState(''),[section,view]=useState('Overview'),[selectedId,pick]=useState(null),[selectedMonth,setMonth]=useState('')
  const [filter,set]=useState(new URLSearchParams(location.search).get('review')==='payments'?'Reported transfers':'All'),[query,search]=useState('')
  function filterBy(choice){
    set(choice);search('')
    const list=document.getElementById('balance-list')
    list?.querySelector('select')?.focus({preventScroll:true})
    list?.scrollIntoView?.({block:'nearest'})
  }
  const {properties,people,rows,asOf}=data
  const selected=people.find(t=>t.id===selectedId)
  const property=properties.find(p=>p.id===propertyId)
  const tenants=property?people.filter(t=>t.property===property):people
  const entries=property?rows.filter(r=>r.person.property===property):rows
  const issues=(property?[property]:properties).flatMap(p=>p.warnings.map(b=>({p,b})))
  const utilities=property?.bills.filter(b=>b.bill_type!=='rent')||[]
  const months=[...new Set(utilities.map(b=>b.month))]
  const month=months.includes(selectedMonth)?selectedMonth:months[0]
  const latest=utilities.filter(b=>b.month===months[0])
  const prior=utilities.filter(b=>months.slice(1,4).includes(b.month))
  const absent=[...new Set(prior.filter(b=>!latest.some(l=>l.bill_type===b.bill_type)).map(title))]
  function go(id='',tab='Overview'){
    set('All');search('');pick(null);view(tab);setProperty(id);setMonth('');window.scrollTo(0,0)
  }
  function open(t){pick(t.id);window.scrollTo(0,0)}
  return <main className="stack">
    <div className="bar">
      {selected?<button onClick={()=>pick(null)}><ArrowLeft/> Back to {property?property.name:'portfolio'}</button>:
        property?<button onClick={()=>go()}><ArrowLeft/> All properties</button>:<p className="eyebrow">Your portfolio</p>}
      {WITH_INBOX&&<Supplier propertyId={propertyId} data={data} openStatements={(id,month)=>{go(id,'Statements');setMonth(month)}}/>}
      <small>{trial?'Test copy · ':demo?'Sample data · ':''}{date(asOf)} · Melbourne</small>
    </div>
    {selected?<Tenant t={selected} asOf={asOf} filter={filter}/>:<>
      <div className="bar"><div className="name"><h1>{property?property.name:'Property overview'}</h1><p>{property?property.address:properties.length+(properties.length===1?' property':' properties')+' · '+count(people.length,'tenant')+' including former tenants'}</p>{property&&<Edit key={property.id} table="properties" row={property}/>}</div>
        <select aria-label="Property" value={propertyId} onChange={e=>go(e.target.value)}>
          <option value="">All properties</option>{properties.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      {property&&<nav aria-label="Property sections">{['Overview','Bills','Statements','Tenants','Rent'].map(label=>
        <button key={label} aria-pressed={section===label} onClick={()=>view(label)}>{label}</button>)}</nav>}
      {!!issues.length&&<section className="warning"><b><AlertCircle/> {count(issues.length,'bill')} to check</b>
        <p>Balances use recorded shares only. Verify these bills before collecting payment.</p>
        {issues.map(({p,b})=><button key={b.id} onClick={()=>go(p.id,b.bill_type==='rent'?'Rent':'Bills')}>{p.name} · {title(b)} · {period(b)} · {money(b.total)} · {b.rows.length?'Review shares':'No shares recorded'} <ChevronRight/></button>)}
      </section>}
      {!properties.length?<article className="card"><h2>No properties found</h2><p>Check that you signed in with the account you use for Settleroo.</p>{!demo&&<a href="/properties">Set up a property →</a>}</article>:<>
        {section==='Overview'&&<>
          <Totals rows={entries} asOf={asOf} filterBy={filterBy}/>
          {property&&<section className="banner">
            <div><h2>{monthNameOrEmpty(months[0])}</h2><p>{latest.length?count(latest.length,'utility bill')+' · '+money(sum(latest,b=>b.total))+' billed':'Rent appears under Rent.'}</p>
            {!!absent.length&&<small>Seen in earlier months only · {absent.join(', ')}. Check whether another bill is expected.</small>}</div>
            {!!latest.length&&<button className="btn-primary" onClick={()=>{setMonth('');view('Statements')}}>Review statements <ArrowRight/></button>}
          </section>}
        </>}
        {(section==='Overview'||section==='Tenants')&&<Who {...{filter,set,query,search}} key={propertyId} people={tenants} open={open} asOf={asOf}/>}
        {!property&&<section><h2 className="section-title">Properties</h2><div className="homes">{properties.map(p=>{
          const summaryRows=p.bills.flatMap(b=>b.rows),s=summary(summaryRows)
          return <button className="card house" key={p.id} onClick={()=>go(p.id)}>
            <div className="bar"><i><Building2/></i><ChevronRight/></div>
            <h3>{p.name}</h3><small>{p.address}</small>
            <div className="house-foot"><span>{count(p.people.filter(t=>!former(t,asOf)).length,'current tenant')}</span><b>{money(s.outstanding)} left</b></div>
            {s.overdue>0&&<small className="danger">{money(s.overdue)} overdue</small>}
          </button>
        })}</div></section>}
        {section==='Bills'&&<Bills bills={utilities} heading="Utility bills"/>}
        {section==='Statements'&&<Statements {...{property,months,month,asOf}} select={setMonth}/>}
        {section==='Rent'&&<Bills bills={property.bills.filter(b=>b.bill_type==='rent')} heading="Rent history" asOf={asOf}/>}
      </>}
    </>}
    <footer><ShieldCheck/> {trial?'Test copy · Discard to return to live records':demo?'Fictional example · No account connected':'Live records · Review changes before confirming.'}</footer>
  </main>
}
function monthNameOrEmpty(m){return m?monthName(m)+' utilities':'No utilities recorded yet'}
