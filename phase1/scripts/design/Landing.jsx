import React,{useEffect,useState,useRef} from 'react'
import {Link} from 'react-router-dom'
import {Layers,ArrowRight,ArrowUpRight,Home,Zap,Wifi,Flame,Play,Pause,Check,Plus,CalendarDays,ShieldCheck,FileText,CheckCircle2,Menu,X,ChevronRight} from 'lucide-react'
import {practice,total,cents,title} from './statements.mjs'
import {money,monthlyCents,freeHomes} from './ledger.mjs'

const icons={electricity:Zap,gas:Flame,internet:Wifi}
function BillIcon({type}){
  const Icon=icons[type]
  return <span className={'lp-icon '+type}><Icon size={17} aria-hidden="true"/></span>
}

function Brand(){
  return <a href="/" className="lp-brand"><span><Layers size={23}/></span>Settleroo</a>
}

function Calculator(){
  const [days,set]=useState(15)
  const account=practice('2026-06-30',days)
  const lines=account.tenants.map(t=>account.bills.map(b=>({b,s:account.billSplits.find(s=>s.tenant_id===t.id&&s.bill_id===b.id)})))
  const [alex,sam]=lines.map(l=>total(l))
  return <section className="lp-calc" aria-label="Interactive bill split">
    <div className="lp-row">
      <div className="lp-name"><span><Home size={21}/></span><div><h2>Harbour House</h2><small>1–30 June · 2 residents</small></div></div>
      <span className="lp-example">Example</span>
    </div>
    <table aria-label="Bill breakdown in Australian dollars">
      <thead><tr><th>Monthly bills</th><th>Alex</th><th>Sam</th></tr></thead>
      <tbody>{account.bills.map((b,i)=><tr key={b.id}>
        <th scope="row"><span><BillIcon type={b.bill_type}/>{title(b.bill_type)}</span></th>
        {lines.map((l,j)=><td key={j}>{money(cents(l[i].s.owed_amount))}</td>)}
      </tr>)}</tbody>
      <tfoot><tr><th scope="row">Total share</th><td>{money(alex)}</td><td>{money(sam)}</td></tr></tfoot>
    </table>
    <div className="lp-try">
      <div className="lp-row"><label htmlFor="day-split">How long did Sam stay?</label><output htmlFor="day-split">{days} {days===1?'day':'days'}</output></div>
      <input type="range" id="day-split" min="1" max="30" value={days} onChange={e=>set(+e.target.value)} aria-valuetext={days+(days===1?' day':' days')} style={{'--pct':(days-1)/29*100+'%'}}/>
      <div className="lp-row">{[1,15,30].map(d=><button key={d} onClick={()=>set(d)}>{d} {d===1?'day':'days'}</button>)}</div>
      <span className="sr-only" role="status">Alex owes {money(alex)}. Sam owes {money(sam)}.</span>
    </div>
    <p className="lp-explain">Alex stayed all 30 days. Electricity and gas follow days in the home. Internet is split equally.</p>
  </section>
}

const scenes=[
  ['Check the current charges','Drop in a bill and review the figures. A previous balance can make this month’s bill look bigger than it is.','Alinta Energy','Electricity · 1–30 June',[['Total balance','$120.00'],['Previous balance','− $30.00']],['Current charges','$90.00']],
  ['Account for a mid-month move','Alex stayed for 30 days and Sam for 15. In this home, they share power and gas by days and internet equally.','Harbour House','Electricity, gas and internet',[['Alex · 30 days','$130.00'],['Sam · 15 days','$80.00']],['Household total','$210.00']],
  ['Give each resident one statement','Preview the charges, dates and calculation together. Each resident gets a private view of their own share.','Alex’s statement','Harbour House · 1–30 June',[['Electricity','$60.00'],['Gas','$40.00'],['Internet','$30.00']],['Total due','$130.00']],
  ['Track what’s still owed','A reported transfer stays pending until you confirm receipt. A partial payment leaves the remaining balance visible.','Payment history','Alex · Harbour House',[['Original share','$130.00'],['Confirmed receipt','− $100.00']],['Still due','$30.00']]
]
function Walkthrough({playing,play,step,select}){
  const [name,copy,heading,meta,items,amount]=scenes[step]
  useEffect(()=>{
    if(!playing)return
    const timer=setTimeout(()=>step===scenes.length-1?play(false):select(step+1),6000)
    return ()=>clearTimeout(timer)
  },[playing,step,play,select])
  function toggle(){if(!playing&&step===3)select(0);play(!playing)}
  return <section className="lp-walk lp-wrap" id="how-it-works" aria-labelledby="lp-how">
    <div className="lp-center"><p className="lp-over">How it works</p><h2 id="lp-how">From bill to <em>settled.</em></h2></div>
    <div className="lp-pair">
      <div className="lp-steps">{scenes.map(([n],i)=><div className="lp-step" key={n}>
        <button aria-expanded={step===i} onClick={()=>{play(false);select(i)}}><span>0{i+1}</span>{n}<ChevronRight size={18}/></button>
        {step===i&&<p>{copy}</p>}
      </div>)}</div>
      <div className="lp-stage">
        <div key={name} className="lp-paper">
          <span className="lp-doc">{step===3?<CheckCircle2/>:step===1?<CalendarDays/>:<FileText/>}</span>
          <h3>{heading}</h3><p>{meta}</p>
          {items.map(([k,v])=><div key={k} className="lp-row"><span>{k}</span><b>{v}</b></div>)}
          <div className="lp-row lp-due"><b>{amount[0]}</b><b>{amount[1]}</b></div>
        </div>
        <div className="lp-controls"><button onClick={toggle}>{playing?<Pause size={15}/>:<Play size={15}/>} {playing?'Pause':step===3?'Replay tour':'Play tour'}</button>
          <div>{scenes.map(([n],i)=><button key={n} aria-label={n} aria-pressed={step===i} onClick={()=>{play(false);select(i)}}/>)}</div>
          <span>{step+1} / 4</span>
        </div>
      </div>
    </div>
  </section>
}
const faq=[
  ['Can I try Settleroo without signing up?',<>Yes. The <Link to="/demo">interactive demo</Link> uses fictional homes. You can check a bill, preview a resident’s statement and record a sample receipt. Changes reset when you leave.</>],
  ['Where are my existing homes and bills?',<>Open your <a href="/dashboard">existing dashboard</a> and sign in as usual. The beta uses the same login directory and keeps its practice homes separate.</>],
  ['What can I import?', 'The beta reads a PDF, photo, screenshot or downloaded email in your browser. Check the supplier, billing period and current charges before saving. Use fictional or redacted documents. The demo simulates incoming mail.'],
  ['Can I send a statement or collect a payment?', 'The beta lets you preview a combined email and test a private statement link with a signed-in account. It sends no tenant emails and moves no money. Only use sample residents and payment details.'],
  ['How do I get into the private beta?',<>If you have an invitation, <Link to="/signin">sign in</Link> and enter your code once. You can try the demo without an invitation.</>]
]
export default function Landing({section,signedIn}){
  const [open,menu]=useState(false),[playing,play]=useState(false),[step,select]=useState(0)
  const trigger=useRef(null)
  function scroll(id){document.getElementById(id)?.scrollIntoView?.({block:'start'})}
  useEffect(()=>{if(section)scroll(section);else window.scrollTo(0,0)},[section])
  function watch(){menu(false);select(0);play(true);scroll('how-it-works')}
  return <div className="lp" onKeyDown={e=>{if(e.key==='Escape'&&open){menu(false);trigger.current?.focus()}}}>
    <header><div className="lp-wrap lp-top"><Brand/>
      <nav id="landing-menu" className={open?'expanded':''} aria-label="Main">
        {[['how-it-works','How it works'],['plans','Pricing'],['faq','FAQ']].map(([to,label])=><Link key={to} to={'/'+to} onClick={()=>{menu(false);scroll(to)}}>{label}</Link>)}
        <a className="lp-mobile" href="/dashboard">Existing dashboard</a>
      </nav>
      <div className="lp-actions"><a href="/dashboard" className="lp-existing">Existing dashboard</a><Link className="lp-sign" to="/signin">{signedIn?'My workspace':'Sign in'}<ArrowUpRight size={16}/></Link>
      <button ref={trigger} className="lp-mobile" onClick={()=>menu(!open)} aria-expanded={open} aria-label="Toggle menu" aria-controls="landing-menu">{open?<X/>:<Menu/>}</button></div>
    </div></header>
    <main>
      <div className="lp-sky">
        <div className="lp-wrap lp-hero">
          <div className="lp-copy">
            <p className="lp-over"><span/>For landlords of shared homes</p>
            <h1>Split shared bills,<br/><em>down to the day.</em></h1>
            <p className="lp-lead">Turn electricity, gas and internet bills into one clear statement per resident, even when someone moves in halfway through the month.</p>
            <div className="lp-ctas"><Link className="lp-main" to="/demo">Try the demo<ArrowRight size={19}/></Link><button onClick={watch}><Play size={16} fill="currentColor"/>Watch the tour</button></div>
            <p className="lp-note"><Check size={16}/>No sign-up or card needed for the demo.</p>
          </div>
          <Calculator/>
        </div>
      </div>
      <Walkthrough {...{playing,play,step,select}}/>
      <section id="plans" className="lp-pricing"><div className="lp-wrap">
        <div><p className="lp-over">Pricing</p><h2>Free during the beta.</h2><p>Use your invitation to save a practice household. No automatic charges.</p><Link className="lp-main" to="/signin">{signedIn?'Open my workspace':'I have an invitation'}<ArrowRight size={18}/></Link></div>
        <div className="lp-plan"><h3>Proposed plans after beta</h3><div className="lp-row"><span>Up to {freeHomes} homes</span><strong>Free</strong></div><div className="lp-row"><span>{freeHomes+1}+ homes</span><strong>A{money(monthlyCents(freeHomes+1))}<small> / month</small></strong></div><p>One monthly price for all your homes. Residents included.</p></div>
      </div></section>
      <section className="lp-wrap lp-faq" id="faq"><div><p className="lp-over">FAQ</p><h2>Before you start.</h2></div>
        <div>{faq.map(([q,a])=><details key={q}><summary>{q}<Plus size={19}/></summary><p>{a}</p></details>)}</div>
      </section>
    </main>
    <footer className="lp-wrap"><Brand/><span><ShieldCheck size={17}/>Private beta · Sample data only</span><a href="/privacy">Privacy</a><a href="/terms">Terms</a></footer>
  </div>
}
