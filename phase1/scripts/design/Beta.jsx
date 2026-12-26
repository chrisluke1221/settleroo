import {FeedbackProvider,FeedbackNav,Prompt,ContactChoice,Founder,useFeedback} from './Feedback'
import {Auth,authenticated,signOut} from './Auth'
import React,{useState as use,useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {HashRouter,Link,useNavigate,useLocation} from 'react-router-dom'
import {Building2,Plus,Layers,Zap,Flame,Wifi,Droplet,FileText,ShieldCheck,CalendarClock,Upload,Download,Copy,RefreshCw,Users} from 'lucide-react'
import {Action} from '../../src/components/Controls'
import {displayDate as date} from '../../src/lib/portfolio'
import {Start} from './Start'
import Import from './Import'
import {activeBills,upcoming,money,day,id,balance,remaining,preview,suggested,examples,freeHomes,monthlyCents} from './ledger.mjs'
import {cents,title} from './statements.mjs'
import {draftAmount} from './charges.mjs'
import {utilities,plusDays,frequencies} from './local/cycles.mjs'
import {sampleAddresses} from './household.mjs'

const Primary=p=><Action variant="primary" {...p}/>
const Field=({label,value,change,...attrs})=><label>{label}<input className="input-field" value={value??''} onChange={e=>change(e.target.value)} {...attrs}/></label>
const Tick=({value,change,children})=><label className="check"><input type="checkbox" checked={value} onChange={e=>change(e.target.checked)}/>{children}</label>
const Go=({to,children,primary})=><Link to={to} className={'ui-action '+(primary?'btn-primary':'btn-secondary')}>{children}</Link>
const HomeLink=({h})=><Link className="quiet" to={'/home/'+h.id}>{h.name}</Link>
const tag=(n,label)=>n+' '+label+(n===1?'':'s')
const fmt=b=>date(b.periodStart)+' – '+date(b.periodEnd)
const sum=bs=>bs.reduce((n,b)=>n+cents(b.amount),0)
const monthly=count=>monthlyCents(count)?'A'+money(monthlyCents(count))+' per month total':'Free'
const planText='Up to '+freeHomes+' homes free. For '+(freeHomes+1)+' or more, '+monthly(freeHomes+1)+'.'
const ago=t=>new Date(t).toLocaleString('en-AU',{dateStyle:'medium',timeStyle:'short'})
function Icon({type}){
  const Pic=({electricity:Zap,gas:Flame,internet:Wifi,water:Droplet,home:Building2})[type]||FileText
  return <span className={'spot '+type}><Pic size={20}/></span>
}
async function request(body,token){
  const response=await authenticated(token?'/api/resident':'/api/workspace',{cache:'no-store',redirect:'error',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,token})}:{})})
  const result=await response.json()
  if(!response.ok)throw Error(result.error||'Sign in again and retry.')
  return result
}
const missingTypes=h=>(h.expected||[]).filter(t=>!activeBills(h).some(b=>b.billType===t))
function Guide({state,h,page}){
  const home=h||state?.homes.find(x=>x.mode==='share')
  if(!state||page==='account'||home?.mode==='expense'||home?.statements.length||(!h&&page==='new'&&state.homes.length)||(!home&&state.homes.length))return null
  const step=!home?1:!home.people.length?2:activeBills(home).length?4:3
  const url=!home?'/new':!home.people.length?'/edit/'+home.id:'/home/'+home.id
  const next=['','Add a home','Add residents','Add your first bills','Review your drafts'][step]
  return <section className="guide" aria-label="Setup progress">
    <div className="spread"><b>First statement · Step {step+1} of 5</b><small>Progress saved after each step</small></div>
    <ol>{['Workspace','Home','Residents','Bills','Statement'].map((name,i)=><li key={name} aria-current={step===i?'step':undefined} className={step>=i?'reached':''}>{name}</li>)}</ol>
    {!page&&home&&<Link className="quiet" to={url}>Continue with {home.name} · {next} →</Link>}
  </section>
}
function Coverage({home}){
  if(!home.expected?.length)return null
  const missing=missingTypes(home)
  return <div className="notice"><b>{home.expected.length-missing.length} of {home.expected.length} expected utilities in this batch</b>
    <small>{missing.length?'Still expected · '+missing.map(title).join(', ')+'. Add them later or review what you have.':'All expected types are included. Check each billing period.'}</small></div>
}
function Enrol({run}){
  const [invite,set]=use('')
  return <section className="intro column"><p className="eyebrow">Invitation required</p><h1>Activate your practice workspace</h1>
    <p>Enter your single-use invitation. You’ll only need it once for this login. A resident statement opens directly from its own link.</p>
    <Field label="Invitation code" autoComplete="off" value={invite} change={set}/>
    <div className="tools"><Primary disabled={!invite.trim()} onClick={()=>run({action:'enrol',invite})}>Activate workspace</Primary><Go to="/demo">Try the demo</Go></div>
  </section>
}
function Join({run}){
  const [name,set]=use(''),[agree,check]=use(false)
  return <section className="welcome">
    <div className="column">
      <p className="eyebrow">Step 1 of 5 · Practice workspace</p>
      <h1>One statement.<br/>Every bill explained.</h1>
      <p className="lead">Bring the bills for each shared home together. Check who lived there, explain each share and track what’s left to pay.</p>
      <div className="feature"><div className="spread"><b>Harbour House</b><small>Example · Alex’s share</small></div>
      {examples.map((x,i)=><div className="line" key={x.billType}><Icon type={x.billType}/><div><b>{title(x.billType)}</b><small>{x.supplier}</small></div><b>{money([6000,4000,3000][i])}</b></div>)}
      <div className="spread total"><b>One monthly statement</b><strong>$130.00</strong></div></div>
    </div>
    <div className="panel column start">
      <h2>Create your workspace</h2>
      <p className="muteb">You’re signed in. You can return to this workspace with the same account.</p>
      <Field label="Workspace name" placeholder="My shared homes" maxLength={50} value={name} change={set}/>
      <Tick value={agree} change={check}>I’ll use fictional residents and redacted bills only. I understand this beta saves my reviewed entries and sends no email or money.</Tick>
      <Primary disabled={!name.trim()||!agree} onClick={()=>run({action:'join',name,agree},()=>'/practice')}>Create free workspace</Primary>
      <small>Free during beta. After beta, our proposed plan covers up to {freeHomes} homes for free. For {freeHomes+1} or more, {monthly(freeHomes+1)}. No automatic subscription.</small>
      <small>Next, add an empty home or start with two sample residents. Your live properties are unchanged.</small>
      <Link to="/demo" className="quiet">Try the three-home demo first</Link>
    </div>
  </section>
}
function Overview({state}){
  const homes=state.homes
  if(!homes.length)return <div className="intro column">
    <p className="eyebrow">{state.name} · Getting started</p><h1>Add your first home</h1>
    <p className="lead">Practise with two residents and three bills, or build a fictional home from scratch. Changes here only affect Practice.</p>
    <div className="panel column">
      {[[Building2,'Set up the household','Choose how to handle expenses and add move-in dates.'],[Layers,'Bring your bills together','Add a sample month or read a redacted PDF or screenshot on your device.'],[Users,'Review each resident’s share','Open their statement, report a transfer and confirm a receipt.']].map(([I,name,body])=><div key={name} className="line"><span className="spot"><I size={21}/></span><div><b>{name}</b><small>{body}</small></div></div>)}
      <div className="tools"><Go primary to="/new">Add first home</Go><Link className="quiet" to="/demo">Explore the demo</Link></div>
    </div>
    <Prompt topic="welcome"/>
  </div>
  const pending=homes.flatMap(h=>h.statements).filter(s=>s.reported),next=homes.flatMap(h=>upcoming(h).map(b=>({...b,h}))).sort((a,b)=>a.next.localeCompare(b.next))
  return <div className="column"><div className="spread"><div><p className="eyebrow">{state.name}</p><h1>Your homes</h1></div><Go primary to="/new"><Plus size={17}/> Add home</Go></div>
    <div className="metrics">{[['Outstanding',money(homes.reduce((n,h)=>n+balance(h),0))],['Bills to review',homes.reduce((n,h)=>n+(h.mode==='share'?activeBills(h).length:0),0)],['Transfers to check',pending.length]].map(([label,value])=><div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>
    {pending.length>0&&<div className="notice">{pending.map(s=><Link key={s.ref} className="quiet" to={'/statement/'+s.ref}>{s.name} reported a transfer · {s.property} · Check receipt</Link>)}</div>}
    <div className="cols"><div className="panel column"><h2>Properties</h2>
      {homes.map(h=><Link key={h.id} className="line pick" to={'/home/'+h.id}><Icon type="home"/><div><b>{h.name}</b><small>{h.address!==h.name&&h.address+' · '}{h.mode==='share'?tag(h.people.length,'resident')+' · '+tag(activeBills(h).length,'draft'):'Expense review only'}</small></div><div className="right"><b>{money(h.mode==='share'?balance(h):sum(h.bills))}</b><small>{h.mode==='share'?'Outstanding':'Expenses'}</small></div></Link>)}
    </div><div className="panel column"><h2><CalendarClock size={20}/> Expected bills</h2><small>Estimates use the last bill’s period end and frequency. Add a bill when it arrives.</small>
      {!next.length&&<p>Choose a frequency on your first bill to see upcoming dates.</p>}
      {next.map(({h,...b})=><Link key={b.id} to={'/bill/'+h.id+'?next='+b.id} className="line pick"><Icon type={b.billType}/><div><b>{b.supplier}</b><small>{h.name} · {title(b.billType)}</small></div><div className="right"><b>{date(b.next)}</b><small>{b.next<day()?'Check for missing bill':'Add next bill'}</small></div></Link>)}</div></div>
  </div>
}
function person(start,name='',room=''){
  return {id:id(),name,room,move_in_date:start,move_out_date:'',number_of_occupants:1}
}
function HomeForm({h,run,state}){
  const today=day()
  const [convert,approve]=use(false)
  const [form,set]=use(()=>h?{expected:h.expected||[],id:h.id,name:h.name===h.address?'':h.name,address:h.address,mode:h.mode,lead:h.lead,people:h.people.length?h.people:[person(plusDays(today,-29))],payee:h.payee,payid:h.payid}:{expected:[],name:'',address:'',mode:'',people:[],payee:'Example Rentals',payid:'rent@example.invalid',lead:0})
  const patch=x=>set({...form,...x})
  const field=(key,label,attrs={})=><Field label={label} value={form[key]} change={v=>patch({[key]:v})} {...attrs}/>
  const fill=()=>{
    let n=1
    while(state.homes.some(x=>x.name==='Bay House '+n))n++
    patch({mode:'share',expected:['electricity','gas','internet'],name:'Bay House '+n,address:'Unit '+n+', 7 Fictional Way, Carlton VIC 3053',people:[person(plusDays(today,-29),'Alex Kim','Room 1'),person(plusDays(today,-14),'Sam Lee','Room 2')]})
  }
  return <div className="column">{h?<HomeLink h={h}/>:<p className="eyebrow">Household setup</p>}<h1>{h?(h.mode==='share'&&!h.people.length?'Add residents':'Edit household'):'Add a home'}</h1>
    {!h&&state.homes.length>=freeHomes&&<p className="notice"><b>Adding home {state.homes.length+1} is free during beta.</b> After beta, the proposed price for all {state.homes.length+1} homes is {monthly(state.homes.length+1)}. Saving won’t start a subscription.</p>}
    {!h&&<div className="notice spread"><span>For a quick rehearsal, start with two residents and a mid-month move.</span><Action onClick={fill}>Use Bay House, Alex and Sam</Action></div>}
    <div className="cols even"><div className="column"><section className="panel column"><h2>Property details</h2>
      {field('address','Supply address',{list:'addresses',maxLength:180,placeholder:'Use a fictional address'})}<datalist id="addresses">{sampleAddresses.map(a=><option key={a}>{a}</option>)}</datalist>
      {field('name','Display name (optional)',{maxLength:100,placeholder:form.address||'Defaults to the address'})}
      {!h||h.mode==='expense'?<fieldset className="column"><legend>How will you use this home?</legend>
        {[['expense','Review expenses only','Choose this for landlord recovery, shared meters or uncertainty. No resident statements.'],['share','Practise an agreed split','Fictional housemates who agreed to share costs. This does not establish a right to bill tenants.']].map(([mode,label,hint])=><label key={mode} className="check"><input type="radio" name="mode" checked={form.mode===mode} onChange={()=>{approve(false);patch({mode})}}/><span>{label}<small>{hint}</small></span></label>)}
      </fieldset>:<p>Changes apply to future statements. Previous statements keep their original details.</p>}
      <fieldset className="column"><legend>Which utilities do you expect? (optional)</legend>
       <div className="answers">{['electricity','gas','internet','water'].map(t=><button key={t} aria-pressed={form.expected.includes(t)} onClick={()=>patch({expected:form.expected.includes(t)?form.expected.filter(k=>k!==t):[...form.expected,t]})}>{title(t)}</button>)}</div>
       <small>We’ll flag missing types before you combine bills. You can change this list later.</small>
      </fieldset>
    </section>
    {form.mode==='share'&&<section className="panel column"><h2>Payment settings</h2>
      {field('payee','Sample recipient')}{field('payid','Test PayID')}<small>Use an address ending in @example.invalid. No money moves.</small>
      <Field type="number" min="0" max="30" label="Days before supplier payment" value={form.lead} change={v=>patch({lead:Number(v)})}/>
      <small>Zero uses the first payment date. You can override the date at statement review.</small></section>}</div>
      <div className="column">{form.mode==='share'&&!form.people.length?<section className="panel column"><h2>Next, add residents</h2><p>Save this home first. Then enter move-in dates to calculate everyone’s share. You can return later from Homes.</p></section>:form.mode==='share'?<section className="panel column"><h2>Residents</h2><small>Use fictional names. Both move dates count. Record a move-out date to keep history.</small>
        {form.people.map((p,i)=>{
          const attr=(key,label,props={})=><Field label={label} value={p[key]} change={v=>patch({people:form.people.map(o=>o.id===p.id?{...p,[key]:key==='number_of_occupants'?Number(v):v}:o)})} {...props}/>
          return <fieldset key={p.id} className="column blockline"><div className="spread"><b>Resident {i+1}</b>{form.people.length>1&&(!h||!h.people.some(o=>o.id===p.id))&&<button className="quiet" onClick={()=>patch({people:form.people.filter(o=>p.id!==o.id)})}>Remove</button>}</div>
            {attr('name','Name')}<div className="pair">{attr('room','Room')}{attr('number_of_occupants','Occupants',{type:'number',min:1,max:30})}</div>
            <div className="pair">{attr('move_in_date','Moved in',{type:'date'})}{attr('move_out_date','Last day (optional)',{type:'date'})}</div></fieldset>
        })}
        <Action icon={Plus} onClick={()=>patch({people:[...form.people,person(today)]})}>Add resident</Action></section>:<p className="notice">{form.mode?'Only the household’s expenses will be saved.':'Choose how to handle expenses before continuing.'}</p>}
        {h?.mode==='expense'&&form.mode==='share'&&h.bills.length>0&&<section className="warning"><b>Check before converting</b>{h.bills.map(b=><p key={b.id}>{b.supplier} · {fmt(b)} · {money(cents(b.amount))}</p>)}<Tick value={convert} change={approve}>Include these expenses as drafts for review. No statements are created yet.</Tick></section>}
        <div className="tools"><Primary disabled={!form.mode||(h?.mode==='expense'&&form.mode==='share'&&!!h.bills.length&&!convert)} onClick={()=>run({action:'home',home:h?.id,setup:!h,convert,value:form},r=>(form.mode==='share'&&!form.people.length?'/edit/':'/home/')+r.home)}>{form.mode==='share'&&!form.people.length?'Save and add residents':h&&!h.people.length&&form.mode==='share'?'Save residents':'Save home'}</Primary><Go to={h?'/home/'+h.id:'/practice'}>Cancel</Go></div>
      </div>
    </div></div>
}
function Property({h,run}){
  const bills=activeBills(h),share=h.mode==='share',url='/home/'+h.id
  const [remove,setRemove]=use('')
  const expected=upcoming(h)
  if(share&&!h.people.length)return <section className="panel column"><h1>{h.name}</h1><p>Your home is saved. Add the people who share expenses to continue.</p><Go primary to={'/edit/'+h.id}>Add residents</Go></section>
  return <div className="column"><Link className="quiet" to="/practice">All homes</Link>
    <div className="spread"><div><h1>{h.name}</h1><p className="muteb">{h.address}</p></div><Go to={'/edit/'+h.id}>Edit household</Go></div>
    {share&&<div className="metrics"><div><small>Outstanding</small><strong>{money(balance(h))}</strong></div><div><small>Current drafts</small><strong>{money(sum(bills))}</strong></div><div><small>Residents on file</small><strong>{h.people.length}</strong></div></div>}
    {(bills.length>0||!h.bills.length)&&<Coverage home={h}/>}
    <div className="cols"><div className="column">
      <section className="panel column"><div className="spread"><h2>{share?'Bills to combine':'Expenses'}</h2><Go primary to={'/bill/'+h.id}><Plus size={16}/> Add bill</Go></div>
        {!bills.length&&<p>{h.bills.length?'All bills have been included. Add your next bill when it arrives.':'Add bills as they arrive. Start with a sample month or a redacted file.'}</p>}
        {!h.bills.length&&<Go to={'/sample/'+h.id}>Try three sample bills</Go>}
        {bills.map(b=><div key={b.id}><div className="line"><Icon type={b.billType}/><div><b>{title(b.billType)} · {b.supplier}</b><small>{fmt(b)}</small></div><b>{money(cents(b.amount))}</b></div>
          <div className="tools"><Link className="quiet" to={'/bill/'+h.id+'?edit='+b.id}>Edit</Link>{remove===b.id?<><button className="danger" onClick={()=>{run({action:'remove',home:h.id,bill:b.id});setRemove('')}}>Confirm removal</button><button onClick={()=>setRemove('')}>Cancel</button></>:<button className="quiet" onClick={()=>setRemove(b.id)}>Remove</button>}</div>
        </div>)}
        {!!bills.length&&<div className="spread total"><b>{share?'Draft total':'Total expenses'}</b><strong>{money(sum(bills))}</strong></div>}
        {share&&!!bills.length&&<Go primary to={'/review/'+h.id}>Review combined statements</Go>}
        {!share&&<small>Use Edit household to switch to an agreed split. Expense review only. No statements or requests will be created.</small>}</section>
      {!h.bills.length?<Prompt topic="setup"/>:bills.some(b=>b.digest)&&<Prompt topic="import"/>}
      {share&&<div className="panel column"><h2>Resident statements</h2>
        {!h.statements.length&&<small>Once approved, each resident has one statement covering all included bills.</small>}
        {h.statements.map(s=><Link className="line pick" key={s.ref} to={'/statement/'+s.ref}><span className="avatar">{s.name[0]}</span><div><b>{s.name} · {s.room}</b><small>{s.ref} · Due {date(s.due)}</small></div><div className="right"><b>{money(remaining(s))}</b><small>{s.reported?'Check transfer':!remaining(s)?'Settled':s.paid?'Partial payment':'Outstanding'}</small></div></Link>)}
      </div>}
    </div><aside className="column">
      {share&&<div className="panel column"><h2>Household</h2>{h.people.map(p=><div key={p.id}><b>{p.name} · {p.number_of_occupants}×</b><small>{date(p.move_in_date)} – {p.move_out_date?date(p.move_out_date):'Present'}</small></div>)}<p className="blockline">Test PayID · {h.payid}</p></div>}
      <div className="panel column"><h2>Expected bills</h2><small>Estimated period end based on your last bill. Open a row to add the next one.</small>
        {expected.map(b=><Link className="line pick" key={b.id} to={'/bill/'+h.id+'?next='+b.id}><Icon type={b.billType}/><b>{b.supplier}</b><div className="right"><small>{date(b.next)}</small>{b.next<day()?'Check bill':'Add next'}</div></Link>)}</div>
      {h.bills.some(b=>b.batch)&&<details className="panel"><summary>Included bills</summary>{h.bills.filter(b=>b.batch).map(b=><div className="blockline" key={b.id}><b>{title(b.billType)} · {b.supplier} · {money(cents(b.amount))}</b><small>{fmt(b)}</small></div>)}</details>}
    </aside></div></div>
}
const suppliers={electricity:['Alinta Energy','Sumo','AGL','Origin Energy','EnergyAustralia'],gas:['Alinta Energy','Sumo','AGL','Origin Energy','EnergyAustralia'],internet:['Aussie Broadband','Telstra','Optus','TPG','Superloop'],water:['Yarra Valley Water','Greater Western Water','South East Water','Sydney Water']}
function Bill({h,run,samples,query}){
  const prior=activeBills(h).find(b=>b.id===query.get('edit')),next=upcoming(h).find(b=>b.id===query.get('next'))
  const [open,toggle]=use(false),[read,source]=use(null),[checked,check]=use(false)
  const base={supplier:'',billType:'electricity',amount:'',months:1,periodStart:'',periodEnd:'',directDebitDate:'',providerDueDate:'',providerIssueDate:''}
  const [b,set]=use(()=>prior||(next?{...base,supplier:next.supplier,billType:next.billType,months:next.months,periodStart:plusDays(next.periodEnd,1),periodEnd:next.next}:base))
  const patch=x=>{set({...b,...x,sample:false});check(false)}
  const field=(key,label,attrs={type:'date'})=><Field label={label} value={b[key]} change={v=>patch({[key]:v})} {...attrs}/>
  const fill=row=>{
    if(row.digest&&h.bills.some(x=>x.id!==prior?.id&&x.digest===row.digest))throw Error('repeat')
    source(row);toggle(false);check(false)
    set({...base,...row.fields,months:b.months,supplier:row.provider||'',amount:draftAmount(row),digest:row.digest})
  }
  const items=samples?examples.map(e=>({...base,...e,amount:(e.amount/100).toFixed(2),periodStart:plusDays(day(),-29),periodEnd:day(),directDebitDate:plusDays(day(),10),sample:true})):[b]
  return <div className="column"><HomeLink h={h}/><h1>{samples?'Check the sample month':prior?'Edit bill':next?'Add next bill':'Add a bill'}</h1>
    <div className="cols"><section className="panel column">
      {samples?<><h2>Three fictional bills</h2><p>{h.address} · {fmt(items[0])}</p>
        {items.map(x=><div className="line" key={x.billType}><Icon type={x.billType}/><div><b>{title(x.billType)} · {x.supplier}</b><small>{x.billType==='electricity'?'$120 balance less $30 from last month':'Current charge'}</small></div><b>{money(cents(x.amount))}</b></div>)}
        <div className="spread total"><b>Current charges</b><strong>{money(sum(items))}</strong></div>
        <small>Monthly · Direct debit {date(items[0].directDebitDate)}</small></>:<>
        <div className="spread"><h2>Supplier details</h2><Action onClick={()=>toggle(true)} icon={Upload}>Import a file</Action></div>
        <small>Import a redacted PDF, screenshot or downloaded email on this device, or enter details below. This workspace does not monitor your mailbox.</small>
        {read&&<div className="notice"><b>{read.source}</b><p>{draftAmount(read)?'Labelled charge found. Verify before saving.':'Amount needs manual review.'}</p>{[...read.figures,...read.flags].map((v,i)=><p key={i}>{v}</p>)}</div>}
        <label>Utility<select className="input-field" value={b.billType} onChange={e=>patch({billType:e.target.value})}><option value="">Choose utility</option>{utilities.map(t=><option key={t} value={t}>{title(t)}</option>)}</select></label>
        {field('supplier','Supplier',{list:'suppliers',placeholder:'Choose or type a supplier'})}<datalist id="suppliers">{suppliers[b.billType]?.map(s=><option key={s}>{s}</option>)}</datalist>
        <div className="pair">{field('periodStart','Period start')}{field('periodEnd','Period end')}</div>
        {field('amount','Current charges (AUD)',{inputMode:'decimal',placeholder:'0.00'})}
        <div className="pair">{field('directDebitDate','Direct debit')}{field('providerDueDate','Supplier due')}</div>
        <div className="pair">{field('providerIssueDate','Issue date')}<label>Frequency<select className="input-field" value={b.months} onChange={e=>patch({months:Number(e.target.value)})}><option value={0}>Once</option>{Object.entries(frequencies).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label></div>
      </>}
    </section>
    <aside className="panel column"><h2>Check before saving</h2><p><b>{h.name}</b><small>{h.address}</small></p><p>Exclude old balances and credits. If the correct amount is unclear, leave this bill out until you’ve checked it.</p>
      {!samples&&!b.directDebitDate&&!b.providerDueDate&&h.mode==='share'&&<small>Add a supplier payment date for a suggested deadline, or set the resident deadline at review.</small>}
      <Tick value={checked} change={check}>I checked the property, dates and current charges.</Tick>
      <Primary disabled={!checked} onClick={()=>run({action:prior?'edit':'add',home:h.id,bill:prior?.id,checked,items},()=>'/home/'+h.id)}>{samples?'Add 3 bills':prior?'Save changes':'Save bill'}</Primary>
      <small>{h.mode==='share'?'Review all your drafts together before creating any statements.':'These costs are for your records only.'}</small>
    </aside></div>
    {open&&<Import localOnly scope={h.id} close={()=>toggle(false)} today={day()} receive={fill}/>}
  </div>
}
function Sheet({s}){
  return <section className="panel column sheet">
    <p className="eyebrow">{s.name} · {s.room||s.property}</p>
    <h2>{s.lines.map(l=>title(l.billType)).join(' + ')}</h2><p>{s.address}</p>
    <div className="notice spread"><div><small>{remaining(s)?'Remaining · Due '+date(s.due):'Settled in full'}</small><strong>{money(remaining(s))}</strong></div><small>Original {money(s.total)}<br/>Confirmed {money(s.paid)}</small></div>
    {s.lines.map(l=><div className="blockline" key={l.billType}>
      <div className="line"><Icon type={l.billType}/><div><b>{title(l.billType)} · {l.supplier}</b><small>{date(l.start)} – {date(l.end)}</small></div><b>{money(l.amount)}</b></div>
      <details><summary>How your share was calculated</summary><p>{l.billType==='internet'?'Equal per person · '+l.units+' of '+l.weight+' occupants':l.days+' days × '+l.people+' occupant(s) · '+l.units+' of '+l.weight+' person-days'} · Household charge {money(l.charge)}</p></details>
      <details><summary>{l.sample?'Fictional bill details':'Reviewed bill details'}</summary><small>{l.supplier} · {s.address}<br/>{date(l.start)} – {date(l.end)} · Current charges {money(l.charge)}<br/>Summary only. Ask the manager for the original.</small></details>
    </div>)}
    <div className="blockline"><b>Test PayID · {s.payee}</b><p>{s.payid}</p><small>Reference · {s.ref||'Assigned on approval'} · Do not send money.</small></div>
    {s.receipts?.map((r,i)=><div key={i} className="spread"><small>Confirmed {date(r.date)}</small><b>{money(r.amount)}</b></div>)}
    {s.reported&&<p className="notice">Transfer reported. The balance changes after the manager confirms receipt.</p>}
  </section>
}
function Review({h,run}){
  const [due,set]=use(suggested(h)),[selected,choose]=use(0),[checked,check]=use(false)
  let groups=[],problem=''
  try{groups=preview(h,due)}catch(e){problem=e.message}
  const bills=activeBills(h)
  return <div className="column"><HomeLink h={h}/><h1>Check the monthly split</h1><div className="cols even">
    <section className="panel column"><h2>{tag(bills.length,'bill')} · {money(sum(bills))}</h2>
      <Coverage home={h}/>
      <Field type="date" label="Resident deadline" value={due} change={v=>{set(v);check(false)}}/>
      <small>{h.lead?h.lead+' days before the earliest payment':'Same day as the earliest payment'} by default. Change this month only.</small>
      {problem?<div className="warning">{problem}</div>:<>
        <p>Select each resident to preview their statement.</p>
        {groups.map((g,i)=><button className="line pick" key={g.personId} aria-pressed={selected===i} onClick={()=>choose(i)}><span className="avatar">{g.name[0]}</span><div><b>{g.name}</b><small>{g.room} · {tag(g.lines.length,'bill')}</small></div><b>{money(g.total)}</b></button>)}
        <Tick value={checked} change={check}>I checked the recipients, split and deadline. This locks the bills into private beta statements. No emails will be sent.</Tick>
        <Primary disabled={!checked} onClick={()=>run({action:'issue',home:h.id,due,checked,totals:groups.map(g=>[g.personId,g.total])},r=>'/statement/'+r.state.homes.find(v=>v.id===h.id).statements.find(s=>s.personId===groups[selected].personId&&s.due===due).ref)}>Create {tag(groups.length,'statement')}</Primary>
      </>}
    </section>
    {groups[selected]&&<Sheet s={groups[selected]}/>}
  </div></div>
}
function StatementPage({h,s,run}){
  const [amount,input]=use(''),[checked,check]=use(false),[url,link]=use(''),[message,tell]=use('')
  function submit(action,extra={}){
    run({action,home:h.id,ref:s.ref,...extra},r=>{
      if(action==='link')link(location.origin+'/#/resident/'+r.token)
      if(action==='revoke')link('')
      tell(({receipt:'Receipt saved.',revoke:'Previous access removed.',link:'Link created. Keep it private.'})[action])
      input('');check(false)
    })
  }
  const [previewing,show]=use(false)
  if(previewing)return <div className="intro column"><Action onClick={()=>show(false)}>Back to statement</Action><p className="notice">Read-only resident preview · This does not claim a private link.</p><Sheet s={s}/></div>
  return <div className="column"><HomeLink h={h}/><h1>Statement {s.ref}</h1>
    <p className="notice">Statement created · No email has been sent. You can safely preview the resident view below.</p>
    <Prompt topic={s.paid?'return':'statement'}/>
    <div className="cols even"><Sheet s={s}/><aside className="column">
      {!!message&&<p role="status" className="notice">{message}</p>}
      <div className="panel column"><h2>Resident access</h2>
        <Action onClick={()=>show(true)}>Preview as resident</Action>
        <small>Use a private link only for a separate sign-in test. Only people with access to this beta can use it. The first account to accept gets access for seven days from creation.</small>
        <details><summary>Preview email</summary><p>Hi {s.name}, your statement for {s.property} covers {s.lines.map(l=>l.billType).join(', ')}. {remaining(s)?money(remaining(s))+' is due '+date(s.due)+'.':'Your balance is settled.'} Open your private statement to check the breakdown. This is a test. No payment is required.</p></details>
        <Primary onClick={()=>submit('link')}>{s.expires?'Replace private link':'Create private link'}</Primary>
        {url&&<div className="tools"><a className="ui-action btn-secondary" href={url}>Open as resident</a><Action icon={Copy} onClick={async()=>{try{await navigator.clipboard.writeText(url);tell('Private link copied.')}catch{tell('Use the browser to copy the Open as resident link.')}}}>Copy link</Action></div>}
        {s.expires&&<><small>{s.opened?'Accepted':'Unclaimed'} · Expires {ago(s.expires)}. Replacing the link disables the previous one.</small><button className="quiet" onClick={()=>submit('revoke')}>Revoke link</button></>}
      </div>
      <section className="panel column"><h2>{remaining(s)?'Record a receipt':'Settled'}</h2>
        {remaining(s)>0?<><Field label="New amount received (AUD)" value={amount} inputMode="decimal" change={v=>{input(v);check(false)}}/>
          <button className="quiet" onClick={()=>{input((remaining(s)/100).toFixed(2));check(false)}}>Use remaining balance</button>
          <Tick value={checked} change={check}>I verified this test receipt. Confirming it permanently reduces the balance.</Tick>
          <Primary disabled={!checked||!amount} onClick={()=>submit('receipt',{amount,checked})}>Confirm receipt</Primary></>:<p>All receipts confirmed. Nothing left to collect.</p>}
      </section>
    </aside></div>
  </div>
}
function Plan({count}){
  const [previewCount,choose]=use(Math.max(1,count))
  return <section className="panel column">
    <h2>Plan</h2>
    <div><strong>Free beta</strong><small>{tag(count,'home')} saved · No charges or automatic subscription</small></div>
    <div className="blockline"><b>Proposed pricing after beta</b><p>{planText} Residents included.</p></div>
    <div className="notice">
      <label htmlFor="preview-homes">Preview monthly cost</label>
      <input id="preview-homes" className="ob-days" type="range" min="1" max="10" step="1" value={previewCount} aria-valuetext={tag(previewCount,'home')} onChange={e=>choose(+e.target.value)}/>
      <div className="spread"><b>{tag(previewCount,'home')}</b><output htmlFor="preview-homes" aria-live="polite">{monthly(previewCount)}</output></div>
    </div>
    <small>Preview only. Moving the slider won’t change your homes or plan.</small>
  </section>
}
function Account({state,run}){
  const [erase,set]=use('')
  const download=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}))
    const a=document.createElement('a');a.download='settleroo-'+day()+'.json';a.href=url;a.click()
    setTimeout(()=>URL.revokeObjectURL(url),3000)
  }
  return <section className="column"><h1>{state.name}</h1>
    <div className="cols"><section className="column panel"><h2>Activity</h2>
      {state.events.map((e,i)=><div className="blockline" key={i}><b>{e.message}</b><small>{e.home} · {ago(e.time)}</small></div>)}</section>
      <aside className="column"><Plan count={state.homes.length}/>
        <ContactChoice/>
        <section className="panel column"><h2>Your data</h2><p>Only reviewed fields, file fingerprints, access records and activity are saved. Imported documents stay on this device.</p>
        <Action icon={Download} onClick={download}>Export workspace</Action>
        <details><summary>Delete beta workspace</summary><p>Removes the saved homes, statements, activity, feedback, interview permission and access links for this account. This cannot be undone. Export first.</p>
          <Field label="Type DELETE to confirm" value={erase} change={set}/>
          <button className="danger" disabled={erase!=='DELETE'} onClick={()=>run({action:'erase',confirm:erase},()=>'/practice')}>Delete my workspace</button></details>
          <small>Deleting the beta workspace leaves your shared Settleroo login and live records intact.</small>
        </section></aside>
    </div>
  </section>
}
function Portal({token}){
  const [data,update]=use(null),[error,fail]=use(''),[busy,set]=use(true)
  async function read(action){
    set(true);fail('')
    try{update(await request({action,paid:data?.statement?.paid},token))}
    catch(e){fail(e.message);update(null)}
    finally{set(false)}
  }
  useEffect(()=>{read('read')},[])
  const s=data?.statement
  return <div className="intro column"><p className="eyebrow">Private resident access</p><h1>Your utility statement</h1>
    {error&&<p role="alert" className="warning">{error}</p>}
    {busy?<p>Checking access…</p>:data?.claim?<section className="panel column"><h2>Open with this account?</h2><p>This test link will be assigned to the account you’re signed in with. Only accept it if this is your statement or you’re testing the resident journey yourself.</p><Primary onClick={()=>read('claim')}>Accept and view statement</Primary></section>:s?<><Sheet s={s}/>
      {remaining(s)>0&&!s.reported&&<Primary onClick={()=>read('report')}>Report test transfer</Primary>}
      <Action icon={RefreshCw} onClick={()=>read('read')}>Refresh statement</Action></>:<Action onClick={()=>read('read')}>Retry</Action>}
    <Link className="quiet" to="/practice">Return to my workspace</Link></div>
}
function Workspace({page,keyId,search}){
  const [data,update]=use(null),[error,fail]=use(''),[busy,set]=use(false),lock=useRef(false)
  const nav=useNavigate()
  const feedback=useFeedback()
  async function run(body,done){
    if(lock.current)return
    lock.current=true;set(true);fail('')
    try{
      const result=await request(body?{...body,revision:data.revision}:null)
      if(body?.action==='enrol'||body?.action==='erase')feedback.send()
      update({state:result.state,revision:result.revision,invite:result.invite})
      const url=done?.(result)
      if(url)nav(url)
    }catch(e){fail(e.message||'Refresh and check your connection.');window.scrollTo(0,0)}
    finally{lock.current=false;set(false)}
  }
  useEffect(()=>{run()},[])
  useEffect(()=>{fail('')},[page,keyId,search])
  const state=data?.state
  const h=state?.homes.find(o=>page==='statement'?o.statements.some(s=>s.ref===keyId):o.id===keyId)
  function screen(){
    if(!data)return busy?<p>Opening your workspace…</p>:null
    if(data.invite)return <Enrol run={run}/>
    if(!state)return <Join run={run}/>
    if(!page||page==='setup')return <Overview state={state}/>
    if(page==='account')return <Account {...{state,run}}/>
    if(page==='new'||page==='edit'&&h)return <HomeForm {...{state,h,run}}/>
    if(h&&page==='home')return <Property {...{h,run}}/>
    if(h&&['bill','sample'].includes(page))return <Bill {...{h,run}} samples={page==='sample'} query={new URLSearchParams(search)}/>
    if(h&&page==='review')return <Review {...{h,run}}/>
    if(h&&page==='statement')return <StatementPage {...{h,run}} s={h.statements.find(s=>s.ref===keyId)}/>
    return <Go to="/practice">Return to homes</Go>
  }
  return <>{error&&<div className="warning spread" role="alert">{error}<Action onClick={()=>location.reload()}>Refresh</Action></div>}
    <Guide state={state} h={h} page={page}/>
    <fieldset disabled={busy} key={page+keyId+search}>{screen()}</fieldset>
    {busy&&data&&<p className="saving" role="status">Saving…</p>}</>
}
function SignedIn(){
  const {pathname,search}=useLocation()
  const [,route,keyId]=pathname.split('/')
  const page=route==='practice'?'':route
  const portal=page==='resident'
  const combined=process.env.SETTLEROO_COMBINED==='yes'
  useEffect(()=>{window.scrollTo(0,0)},[pathname,search])

  const stage=({new:'home',edit:'residents',bill:'bill',sample:'bill',home:'home',review:'review',statement:'statement',account:'account'})[page]||'overview'
  const frame=<div className="beta">
    <header><div className="wrap spread"><a href={combined?"/dashboard":"#/practice"} className="brand"><span><Layers size={22}/></span>Settleroo {!portal&&page!=='founder'&&<em>Practice</em>}</a>
      {!portal&&<nav className="tools">
        {combined&&<><a className="quiet" href="/dashboard">Dashboard</a><a className="quiet" href="/properties">Properties</a></>}
        <Link className="quiet" aria-current={!page?'page':undefined} to="/practice">Practice homes</Link>
        <Link className="quiet" to="/account">Practice Account</Link>
        <FeedbackNav/>
      </nav>}<button className="quiet" onClick={signOut}>Sign out</button></div>
    </header>
    <main className="wrap">{portal?keyId?<Portal token={keyId} key={keyId}/>:<p>Check the link with your manager.</p>:page==='founder'?<Founder/>:<Workspace {...{page,keyId,search}}/>}</main>
    <footer className="wrap"><ShieldCheck size={17}/> {page==='founder'?'Private research · Only contact current volunteers':'Practice · Fictional data only · No tenant emails or payments'}</footer>
  </div>
  return portal?frame:<FeedbackProvider stage={stage}>{frame}</FeedbackProvider>
}
function App(){
  const {pathname}=useLocation()
  return pathname==='/demo'?<Start/>:<Auth><SignedIn/></Auth>
}
createRoot(document.getElementById('root')).render(<HashRouter><App/></HashRouter>)
