import React,{useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {Layers,Building2,Clock,Flame,ShieldCheck,Mail,RotateCcw,Zap,Wifi,Inbox} from 'lucide-react'
import {Action} from '../../src/components/Controls'
import Money from '../../src/components/Money'
import {displayDate as date} from '../../src/lib/portfolio'
import {useDemo} from './demo'
import {Statement} from './Statements'
import {practice,readyLines,bundle,issue,linked,total,title} from './statements.mjs'
import {localDay,plusDays,assess} from './local/cycles.mjs'
import {currentCharge,exampleEvidence} from './onboarding.mjs'
import {allocation} from './flow.mjs'

const steps=['Portfolio','Check bill','Split costs','Statements','Receipts']
const properties=[
  ['Harbour House','Docklands','Gas expected','2 of 3 bills'],
  ['Linden Court','Carlton','Ready','3 of 3 bills'],
  ['Park Lane','Richmond','Settled','3 of 3 bills']
]
export function Frame({children,stage=-1,labels=steps,restart,screen,setup=false}){
  useEffect(()=>{
    window.scrollTo(0,0)
    const h=document.querySelector('main h1')
    if(h){h.tabIndex=-1;h.focus({preventScroll:true})}
  },[screen])
  return <div className="onboard">
    <header><div className="ob-head">
      <Link to="/" className="ob-logo"><span><Layers size={23}/></span>Settleroo</Link>
      <div className="tools">{stage>=0&&<button className="ob-text" onClick={restart}><RotateCcw size={15}/> Restart</button>}
        <Link className="ob-text" to="/signin">My workspace</Link></div>
    </div></header>
    <main className="ob-main">
      {stage>=0&&<div className="ob-progress">
        <div className="spread"><p className="ob-tag">{setup?'Guided setup':'Fictional portfolio'} · {stage+1} of {labels.length}</p>
          <span className="ob-sub">{labels[stage]}</span></div>
        <ol aria-label="Progress">{labels.map((l,i)=><li key={l} className={i<=stage?'active':''} aria-current={i===stage?'step':undefined}><span className="sr-only">{l}</span></li>)}</ol>
      </div>}
      {children}
    </main>
    <footer><ShieldCheck size={17}/>{setup?'Private test · Use fictional or redacted examples only':'Practice only · No mailbox access, emails, payments or saved changes'}</footer>
  </div>
}
function List({arrived=false,detail=false}){
  const [visible,show]=useState('')
  return <div className="ob-list">
    <div className="spread"><b>Property overview</b><span className="ob-sub">3 homes</span></div>
    {properties.map(([name,suburb,status,count],i)=><div key={name}>
      <div className="ob-row">
        <span className={'ob-spot house-'+i}><Building2 size={21}/></span>
        <div className="ob-grow"><b>{name}</b><small>{suburb} · {!i&&arrived?'3 of 3 bills':count}</small></div>
        <span className={'ob-chip '+(!i?'amber':'')}>{!i&&arrived?'Check amount':status}</span>
      </div>
      {!!i&&detail&&<><button className="ob-detail" aria-expanded={visible===name} onClick={()=>show(visible===name?'':name)}>{visible===name?'Hide details':'Check '+name}</button>
        {visible===name&&<p className="ob-sub">{i===1?'All three bills have been reviewed. The two personal statements are ready for approval.':'Both payments have been confirmed. No outstanding balance.'}</p>}</>}
    </div>)}
  </div>
}
function Welcome({begin}){
  return <div className="ob-welcome">
    <div>
      <p className="ob-tag">Welcome to Settleroo</p>
      <h1>One clear statement for each resident.</h1>
      <p className="ob-lead">Manage a few shared homes? Find a missing bill, catch an old balance and check what each person owes.</p>
      <div className="ob-buttons"><Action variant="primary" onClick={begin}>Try the three-home demo</Action>
        <Link to="/signin" className="ui-action btn-secondary">Open my workspace</Link></div>
      <p className="ob-sub">Start with fictional data. No inbox connection or card required. An invitation lets you save a practice home.</p>
    </div>
    <div className="ob-preview"><div className="spread"><span className="ob-tag">Sample portfolio</span><span className="ob-chip">This cycle</span></div>
      <List/>
      <div className="ob-task"><Clock size={19}/><div><b>One bill missing</b><p>Check Harbour House before preparing statements.</p></div></div>
    </div>
  </div>
}
function Split({account,days,setDays,back,approve}){
  const groups=bundle(readyLines(account,account.properties[0]),account.tenants).groups
  return <>
    <p className="ob-tag">Harbour House · Agreed sharing example</p>
    <h1>What changes when Sam moves in?</h1>
    <p className="ob-lead">Alex lived here for all 30 days. Change Sam’s time in the home to see both shares update.</p>
    <div className="ob-grid">
      <div className="ob-card stack">
        <div className="spread"><h2>Sam’s stay</h2><b className="ob-accent">{days} {days===1?'day':'days'}</b></div>
        <input aria-label="Days Sam lived here" className="ob-days" type="range" min="1" max="30" step="1" value={days} onChange={e=>setDays(+e.target.value)}/>
        <div className="tools">{[10,15,30].map(n=><Action key={n} aria-pressed={days===n} onClick={()=>setDays(n)}>{n} days</Action>)}</div>
        <div className="ob-rule"><b>Electricity and gas</b><p>Each person pays for their time here. Sam covers {days} of {30+days} person-days.</p></div>
        <div className="ob-rule"><b>Internet</b><p>Half each for this household, regardless of move-in date.</p></div>
        <p className="ob-sub">These are fictional housemates sharing costs by agreement. A split calculation alone cannot establish what a landlord can charge.</p>
      </div>
      <div className="ob-card stack">
        <div className="spread"><h2>Household total</h2><b className="ob-big"><Money cents={groups.reduce((a,g)=>a+total(g.lines),0)}/></b></div>
        <table className="ob-table"><thead><tr><th>Bill</th><th>Alex</th><th>Sam</th></tr></thead><tbody>
          {groups[0].lines.map(({b},i)=><tr key={b.id}><td>{title(b.bill_type)}</td>{groups.map(g=><td key={g.person.id}><Money dollars={g.lines[i].s.owed_amount}/></td>)}</tr>)}
        </tbody><tfoot><tr><th>Share</th>{groups.map(g=><th key={g.person.id}><Money cents={total(g.lines)}/></th>)}</tr></tfoot></table>
        <p className="ob-sub">Each resident can see the household charge and their own share. Other residents’ details stay private.</p>
        <Action variant="primary" onClick={approve}>Preview statements</Action>
      </div>
    </div>{back}
  </>
}
function Delivery({snapshot,back,finish,days}){
  const account=useDemo(snapshot)
  const [viewer,see]=useState(null)
  const [ok,confirm]=useState(false)
  const sent=!!account.billSplits[0].statement
  const groups=sent?account.tenants.map(person=>({person,lines:linked(account,account.billSplits.find(s=>s.tenant_id===person.id).id)})):bundle(readyLines(account,account.properties[0]),account.tenants).groups
  const paid=account.billSplits.some(s=>s.amount_paid>0)
  const view=i=>{see(i);window.scrollTo(0,0)}
  const complete=()=>finish(groups.map(g=>({name:g.person.name,remaining:total(g.lines)})))
  if(viewer!==null)return <>
    <Statement key={viewer} account={account} lines={groups[viewer].lines} draft={!sent} guided={sent}
      back={<div className="tools"><button className="ob-text" onClick={()=>view(null)}>Back to household</button>
        {paid&&<Action variant="primary" onClick={complete}>See demo results</Action>}</div>}/>
  </>
  return <>
    <p className="ob-tag">Harbour House · 3 bills · 2 residents</p>
    <h1>{paid?'Review the remaining balances':sent?'Check a payment':'Check both statements'}</h1>
    <p className="ob-lead">{paid?'See your results or open a statement to confirm another payment.':sent?'Open Alex’s email, choose Open tenant bill and report a transfer. Then switch to Manager view and confirm a sample $100 receipt.':'Preview each email and open the tenant bill. Check the figures before simulating delivery.'}</p>
    <div className="ob-grid">{groups.map((g,i)=><div className="ob-card stack" key={g.person.id}>
      <div className="spread"><h2>{g.person.name}</h2><span className="ob-chip">{sent?(g.lines.some(l=>l.s.reported)?'Reported':total(g.lines)?'Outstanding':'Settled'):(i?days:30)+' days'}</span></div>
      <div className="ob-big"><Money cents={total(g.lines)}/></div>
      <p className="ob-sub">{g.person.email}</p>
      <Action icon={Mail} onClick={()=>view(i)}>{sent?'Open ':'Preview '}{g.person.name}</Action>
    </div>)}</div>
    <div className="ob-card ob-after stack">
      {sent?<><p className="ob-sub" role="status">Two private emails simulated. The balance only changes after a manager confirms a receipt.</p>
        {paid&&<Action variant="primary" onClick={complete}>See demo results</Action>}</>:<>
        <label className="check"><input type="checkbox" checked={ok} onChange={e=>confirm(e.target.checked)}/>I checked the amounts and recipients.</label>
        <Action variant="primary" disabled={!ok} onClick={()=>{account.changeShares(issue(groups));window.scrollTo(0,0)}}>Simulate 2 emails</Action>
      </>}
    </div>
    {!sent&&back}
  </>
}
function Tour({restart}){
  const [step,go]=useState(-1),[today]=useState(()=>localDay())
  const [arrived,receive]=useState(false),[duplicate,ignore]=useState(false)
  const [answer,pick]=useState(null),[days,setDays]=useState(15)
  const [result,finish]=useState(null),[began,start]=useState(0)
  const evidence=exampleEvidence(today),current=currentCharge(evidence)
  const sample=practice(today,days,(current/100).toFixed(2))
  const due=sample.bills[0].due_date
  const gasPlan={property:'demo',supplier:'Sumo',type:'gas',months:1,count:0,start:plusDays(today,-1)}
  const expected=assess(gasPlan,arrived?[{property:'demo',provider:'Sumo',fields:{billType:'gas'},received:today}]:[],today)
  const retryGas=()=>{
    const repeated=allocation({property:'demo',periodStart:plusDays(today,-29),periodEnd:today,amount:'60',supplier:'Sumo',billType:'gas',dueDate:due},sample,{demo:{}},today)
    ignore(repeated.error?.includes('overlaps'))
  }
  const back=<button className="ob-text ob-after" onClick={()=>go(step-1)}>Previous step</button>
  return <Frame stage={step} screen={step} restart={restart}>
    {step===-1&&<Welcome begin={()=>{start(Date.now());go(0)}}/>}
    {step===0&&<>
      <p className="ob-tag">Simulated inbox · 3 practice homes</p><h1>{arrived?'All three bills have arrived':'Which home needs attention?'}</h1>
      <p className="ob-lead">Check expected bills before combining charges. We’ll work through Harbour House together.</p>
      <div className="ob-grid">
        <div className="ob-card"><List arrived={arrived} detail/></div>
        <div className="ob-card stack">
          <h2>Harbour House</h2>
          {[[Zap,'Electricity','Check balance'],[Wifi,'Internet','Ready'],[Flame,'Gas',expected.possible.length?'Received':'Expected yesterday']].map(([Icon,t,status])=>
            <div className="ob-row" key={t}><Icon size={19}/><b className="ob-grow">{t}</b><span className={'ob-chip '+(status==='Ready'||status==='Received'?'':'amber')}>{status}</span></div>)}
          <p className="ob-sub">First deadline · {date(due)}</p>
          {arrived?<><p role="status" className="guide-note">Sumo gas · $60.00 matched this home. Check the electricity balance next.</p>
            <div className="tools"><Action variant="primary" onClick={()=>go(1)}>Check electricity</Action><Action onClick={retryGas}>Try a duplicate</Action></div>
            {duplicate&&<p role="status" className="caution">Duplicate stopped. The same gas period already exists. Only one $60 bill will be included.</p>}</>:
            <><p>The gas bill is late. In this demo, bring it in now without opening an inbox.</p>
              <Action variant="primary" icon={Inbox} onClick={()=>receive(true)}>Simulate gas arrival</Action></>}
        </div>
      </div>
    </>}
    {step===1&&<>
      <p className="ob-tag">Harbour House · Electricity</p><h1>Which amount belongs to this period?</h1>
      <p className="ob-lead">Settleroo found a previous balance in this example. Check the supplier figures before you split the bill.</p>
      <div className="ob-grid">
        <div className="ob-card ob-invoice stack">
          <p className="ob-tag">Fictional statement</p><h2>{evidence.provider}</h2>
          <p>8 Harbour Walk, Docklands VIC 3008<br/>{date(evidence.fields.periodStart)} – {date(evidence.fields.periodEnd)}</p>
          {evidence.hits.map(h=><div className="ob-row" key={h.label}><span className="ob-grow">{h.label}</span><Money cents={h.cents}/></div>)}
        </div>
        <div className="ob-card stack"><h2>Choose the charge to split</h2>
          {evidence.hits.slice().reverse().map(h=><button className="ob-option" key={h.label} aria-pressed={h.cents===answer} onClick={()=>pick(h.cents)}>
            <span>{h.label}</span><Money cents={h.cents}/></button>)}
          {answer!==null&&(answer===current?<div role="status" className="guide-note">Correct. You kept the previous $30 out of this period.</div>:
            <p className="caution" role="alert">{answer>current?'That includes $30 from the last period.':'That amount belongs to the last period.'} Select only current charges.</p>)}
          <Action variant="primary" disabled={answer!==current} onClick={()=>go(2)}>Review the split</Action>
        </div>
      </div>{back}
    </>}
    {step===2&&<Split account={sample} {...{days,setDays,back}} approve={()=>go(3)}/>}
    {step===3&&<Delivery snapshot={sample} {...{back,days}} finish={balances=>{finish({balances,seconds:Math.round((Date.now()-began)/1000)});go(4)}}/>}
    {step===4&&<div className="ob-narrow">
      <p className="ob-tag">Practice complete</p><h1>Here’s what’s still outstanding</h1>
      <div className="ob-card stack">
        {result.balances.map(x=><div className="ob-row" key={x.name}><b className="ob-grow">{x.name}</b><Money cents={x.remaining}/></div>)}
        <div className="ob-row"><b className="ob-grow">Household remaining</b><b className="ob-big"><Money cents={result.balances.reduce((n,x)=>n+x.remaining,0)}/></b></div>
        <p className="guide-note">You found the missing gas bill, excluded $30 in old charges and checked a transfer. {duplicate?'The duplicate stayed out.':''}</p>
        <p className="ob-sub">Time in this demo · {Math.floor(result.seconds/60)} min {result.seconds%60} sec. This result stays on screen only.</p>
      </div>
      <div className="ob-after stack"><h2>Try a home of your own</h2><p>Open your dashboard to manage real properties. If you have an invitation, choose Practice to save a fictional household.</p>
        <div className="tools"><Link className="ui-action btn-primary" to="/signin">Open my dashboard</Link><Link className="ui-action btn-secondary" to="/practice">Open practice homes</Link><Action onClick={restart}>Run again</Action></div>
      </div>
    </div>}
  </Frame>
}
export function Start(){
  const [key,setKey]=useState(0)
  return <Tour key={key} restart={()=>setKey(k=>k+1)}/>
}
