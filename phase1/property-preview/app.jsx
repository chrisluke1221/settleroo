import React,{useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {createClient} from '@supabase/supabase-js'
import {Layers,Lock,ArrowRight,ArrowLeft,LogOut,RefreshCw,Mail,ChevronRight,ShieldCheck} from 'lucide-react'
import {Workspace} from './controls'
import {persist,correction} from './actions.mjs'
import {readPortfolio} from './data.mjs'
import {portfolio} from './model.mjs'
import {sample,rentExample} from './examples.mjs'
import {gateway} from './live.mjs'
import Portfolio from './portfolio'

const base=SUPABASE_ORIGIN
const production=INTEGRATED&&location.origin==='https://settleroo.netlify.app'
const example=new URLSearchParams(location.search).get('example')
const sampleOnly=INTEGRATED&&(!production||example==='bills'||example==='rent')
const client=createClient(base,PUBLIC_KEY,{
  auth:{flowType:'pkce',...(INTEGRATED?{}:{storageKey:'settleroo-read-only'}),persistSession:!sampleOnly,autoRefreshToken:!sampleOnly,detectSessionInUrl:CALLBACKS},
  global:{fetch:(path,options)=>{
    const url=new URL(path)
    if(url.origin!==base||!['/auth/v1/token','/auth/v1/user','/auth/v1/logout','/auth/v1/verify','/auth/v1/otp'].includes(url.pathname))
      throw Error('Unavailable in preview')
    return fetch(path,{...options,cache:'no-store',redirect:'error'})
  }}
})
const auth=client.auth
const demoCode='48291376'
const emailReturn=location.origin+'/'
const callbackFailed=/[?#&]error(?:_code)?=/.test(location.search+location.hash)
const digits=8
function Login({demo}){
  const [mode,setMode]=useState('entry'),[email,setEmail]=useState(''),[code,setCode]=useState('')
  const [busy,wait]=useState(false),[error,fail]=useState(''),[until,setUntil]=useState(0),[now,tick]=useState(Date.now())
  const sending=useRef(false)
  const seconds=Math.max(0,Math.ceil((until-now)/1000))
  const fictional=mode==='sample',verify=fictional||mode==='verify'
  useEffect(()=>{
    if(!until)return
    const timer=setInterval(()=>{const current=Date.now();tick(current);if(current>=until)clearInterval(timer)},1000)
    return ()=>clearInterval(timer)
  },[until])
  function change(value){if(sending.current)return;setMode(value);setCode('');fail('')}
  async function submit(action){
    if(sending.current)return
    fail('')
    if(action==='sample'){
      if(code===demoCode)demo()
      else fail('That sample code didn’t match. Enter the eight digits shown above.')
      return
    }
    if(action==='send'&&seconds)return
    sending.current=true;wait(true)
    try{
      const address=email.trim()
      let result
      if(action==='google'&&CALLBACKS)result=await auth.signInWithOAuth({provider:'google',options:{redirectTo:emailReturn}})
      else if(action==='send'&&(EMAIL_CODES||CALLBACKS))result=await auth.signInWithOtp({email:address,options:{shouldCreateUser:false,emailRedirectTo:emailReturn}})
      else if(action==='verify'&&EMAIL_CODES)result=await auth.verifyOtp({email:address,token:code,type:'email'})
      else if(action==='password')result=await auth.signInWithPassword({email:address,password:code})
      else return
      if(result.error){
        if(result.error.status===429)fail('Email or sign-in limit reached. Wait before retrying or use another sign-in method.')
        else if(action==='verify')fail('This code is incorrect or expired. Try the latest email or request another code.')
        else if(action==='send')fail('Email delivery is limited in this preview. Try another sign-in method.')
        else fail('Could not sign in. Use your existing account and usual sign-in method.')
        return
      }
      if(action==='send'){
        setMode(EMAIL_CODES?'verify':'link');setCode('');tick(Date.now());setUntil(Date.now()+60000)
      }
    }catch{fail('Could not connect. Check your connection and try again.')}
    finally{sending.current=false;wait(false)}
  }
  return <main className="welcome">
    <section><p className="eyebrow">Landlord preview</p><h1>Who still owes you?</h1>
      <p className="lead">See unpaid rent and utilities across your properties. Check what’s late, what’s due next and what’s already covered.</p>
      <div className="assure"><ShieldCheck/><div><b>You control every change</b><small>Try payments, move-outs and rent changes on a temporary copy. Only confirmed name, address and room edits can update live records.</small></div></div>
    </section>
    <form className="card login" onSubmit={e=>{e.preventDefault();submit(verify?mode:mode==='password'||(!EMAIL_CODES&&!CALLBACKS)?'password':'send')}}>
      <h2>{fictional?'Try a sample code':verify?'Enter your code':mode==='link'?'Check your email':'Sign in to Settleroo'}</h2>
      {mode==='entry'&&CALLBACKS&&<p>Choose the same account you use for your Settleroo properties.</p>}
      {mode==='entry'&&CALLBACKS&&<button type="button" className="btn-secondary" disabled={busy} onClick={()=>submit('google')}>Continue with Google</button>}
      {mode==='entry'&&!EMAIL_CODES&&!CALLBACKS&&<p>Use your existing Settleroo password to open your properties.</p>}
      {mode==='link'?<p>If eligible, <b>{email.trim()}</b> will receive a sign-in link. Open it in this browser on this device. Delivery is restricted to project team members.</p>:
      verify?<>{fictional?<div className="mail"><b><Mail/> Settleroo · Sample email</b><p>Your sign-in code</p><strong>{demoCode}</strong><small>Fictional data only. No email was sent.</small></div>:<p>Enter the eight digits sent to {email.trim()}. Never share this code.</p>}
        <label>Verification code<input required autoFocus inputMode="numeric" autoComplete={fictional?'off':'one-time-code'} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,'').slice(0,digits))} className="otp" placeholder="00000000"/></label></>:
      <><label>Email address<input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com"/></label>
        {(mode==='password'||(!EMAIL_CODES&&!CALLBACKS))&&<label>Password<input type="password" required autoComplete="current-password" value={code} onChange={e=>setCode(e.target.value)}/></label>}
      </>}
      {error&&<p className="warning" role="alert">{error}</p>}
      {mode!=='link'&&<button className="btn-primary" disabled={busy||(verify&&code.length!==digits)||(mode==='entry'&&(CALLBACKS||EMAIL_CODES)&&seconds>0)}>
       {busy?'Please wait…':fictional?'Open sample portfolio':verify?'Verify and continue':mode==='password'||(!EMAIL_CODES&&!CALLBACKS)?'Sign in':seconds?'Try again in '+seconds+'s':EMAIL_CODES?'Email me a code':'Email me a sign-in link'}<ArrowRight/></button>}
      {(mode==='verify'||mode==='link')&&<button disabled={busy||seconds>0} type="button" onClick={()=>submit('send')}>{seconds?'Resend in '+seconds+'s':'Resend email'}</button>}
      {mode==='entry'?<>
        {(CALLBACKS||EMAIL_CODES)&&<button type="button" disabled={busy} onClick={()=>change('password')}>Use my password</button>}
        <hr/><button className="btn-secondary" type="button" disabled={busy} onClick={demo}>Explore sample properties <ChevronRight/></button>
        <button type="button" disabled={busy} onClick={()=>change('sample')}>Try the code demo</button>
        <small>{EMAIL_CODES?'The demo uses fictional records.':'Email codes are in testing. The demo uses fictional records. '+(CALLBACKS?'Live email links are limited to project team members.':'')}</small>
      </>:<button type="button" disabled={busy} onClick={()=>change('entry')}><ArrowLeft/> Back to sign in</button>}
    </form>
  </main>
}

function Manager({initial,session}){
  const [trial,test]=useState(false)
  const demo=!session||trial
  const [baseline,remember]=useState(initial)
  const [source,update]=useState(initial)
  const [inbox,setInbox]=useState(new Map())
  const data=React.useMemo(()=>portfolio(source,!session?'2026-12-28':undefined),[source,session])
  const live=production&&!!session&&!demo
  const api=live?gateway(session,base,PUBLIC_KEY):null
  const [uncertain,block]=useState(false),pending=useRef(false)
  async function commit(action,p){
    if(!api||pending.current||uncertain)throw Error('Refresh first')
    pending.current=true
    try{
      const result=action==='send'?await api.send(p):await api.action(action,p)
      if(!result)throw Error('Unknown result')
      const refreshed=await readPortfolio(session,base,PUBLIC_KEY,AbortSignal.timeout(25000),fetch,true)
      portfolio(refreshed)
      update(refreshed)
    }catch(error){block(true);throw error}
    finally{pending.current=false}
  }
  async function save(table,row,patch){
    const changed=demo?correction(table,row,patch):await persist(session,base,PUBLIC_KEY,table,row,patch)
    update(prev=>({...prev,[table]:prev[table].map(x=>x.id===row.id?{...x,...changed}:x)}))
  }
  function simulate(updateCopy){
    if(!trial&&session){remember(source);test(true)}
    update(updateCopy)
  }
  function reset(){
    update(session?baseline:initial);test(false);setInbox(new Map())
  }
  function deliver(draft){
    if(demo)setInbox(prev=>prev.has(draft.key)?prev:new Map(prev).set(draft.key,draft))
  }
  return <Workspace.Provider value={{demo,trial,source,save,inbox,deliver,simulate,live,api,commit}}>
    {uncertain&&<p role="alert" className="warning">We couldn’t verify the latest records. Refresh and check the ledger before trying again.</p>}
    {trial&&<div className="trial bar" role="status"><b>Test copy · Changes stay in this tab. Nothing is saved to your account.</b><button onClick={reset}>Discard test changes</button></div>}
    <Portfolio data={data} demo={demo}/>
  </Workspace.Provider>
}

function Reader({session,version}){
  const [data,load]=useState(null),[failed,fail]=useState(false)
  useEffect(()=>{
    const ctrl=new AbortController()
    load(null);fail(false)
    const timer=setTimeout(()=>{ctrl.abort();fail(true)},25000)
    readPortfolio(session,base,PUBLIC_KEY,ctrl.signal,fetch,INTEGRATED).then(result=>{
      if(!ctrl.signal.aborted){portfolio(result);load(result)}
    }).catch(()=>{if(!ctrl.signal.aborted)fail(true)}).finally(()=>clearTimeout(timer))
    return ()=>{clearTimeout(timer);ctrl.abort()}
  },[session.access_token,version])
  if(failed)return <main><p role="alert" className="warning">We couldn’t load the complete ledger. Refresh or sign in again. Totals are hidden until all records load.</p></main>
  if(!data)return <main role="status">Checking property balances…</main>
  return <Manager initial={data} session={session}/>
}
const rentWalkthrough=example==='rent'
function App(){
  const [session,set]=useState(undefined),[demo,show]=useState(rentWalkthrough||sampleOnly),[version,refresh]=useState(0)
  const [error,fail]=useState(callbackFailed?'Sign-in wasn’t completed. Please try again.':'')
  useEffect(()=>{
    if(rentWalkthrough||sampleOnly){set(null);return}
    const {data}=auth.onAuthStateChange((event,value)=>{
      if(INTEGRATED&&!value){location.replace('/#/signin?redirect=/workspace/');return}
      set(value);if(value){show(false);fail('')}})
    const restore=e=>{if(e.persisted)location.reload()}
    window.addEventListener('pageshow',restore)
    return ()=>{data.subscription.unsubscribe();window.removeEventListener('pageshow',restore)}
  },[])
  async function exit(){
    if(demo&&sampleOnly)return location.replace(production?'/':'/workspace/?example='+(rentWalkthrough?'bills':'rent'))
    if(demo&&rentWalkthrough)return location.replace(location.origin+'/')
    if(demo)return show(false)
    try{const result=await auth.signOut({scope:'local'});if(result.error)throw result.error}
    catch{fail('Sign out failed. Reconnect and try again.')}
  }
  return <>
    <header><div className="wrap bar"><div className="brand"><i><Layers/></i> Settleroo</div>
      <div className="tools">
        {INTEGRATED&&session&&<>
          <a href="/dashboard">Dashboard</a>
          <a href="/properties">Manage properties</a>
          <a href="/workspace/?example=bills">Try sample bills</a>
          {session.user.app_metadata?.operator===true&&<a href="/operator">Founder</a>}
        </>}
        {sampleOnly&&production&&<a href="/workspace/">Back to live account</a>}
        {sampleOnly&&<a href={rentWalkthrough?'?example=bills':'?example=rent'}>{rentWalkthrough?'Try supplier bills':'Try rent'}</a>}
        <small className="label"><Lock/>{demo?'Sample data':session?(production?'Live account':'Account preview'):'Preview'}</small>
        {session&&<button onClick={()=>refresh(n=>n+1)}><RefreshCw/> Refresh</button>}
        {!sampleOnly&&(demo||session)&&<button onClick={exit}><LogOut/>{demo?'Exit demo':'Sign out'}</button>}</div>
    </div></header>
    {error&&<p role="alert" className="warning wrap">{error}</p>}
    {session===undefined?<main role="status">Checking sign-in…</main>:session?<Reader key={session.user.id+"-"+version} session={session} version={version}/>:demo?<Manager initial={rentWalkthrough?rentExample():sample()}/>:<Login demo={()=>show(true)}/>}
  </>
}
createRoot(document.getElementById('root')).render(<App/>)
