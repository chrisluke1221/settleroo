import React,{useState,useEffect} from 'react'
import {createClient} from '@supabase/supabase-js'
import {useLocation,Navigate} from 'react-router-dom'
import {destination} from './destination.mjs'
import Landing from './Landing'
import {Layers,ShieldCheck} from 'lucide-react'

const combined=process.env.SETTLEROO_COMBINED==='yes'
// The live app uses Supabase's default project-scoped key. Retire only the
// obsolete browser credential. Never copy tokens between account identities.
if(combined){
  try{localStorage.removeItem('settleroo-phase1-session')}catch{/* Storage may be disabled. */}
}
const client=createClient(process.env.REACT_APP_SUPABASE_URL,process.env.REACT_APP_SUPABASE_ANON_KEY,{
  auth:{flowType:'pkce',...(combined?{}:{storageKey:'settleroo-phase1-session'}),detectSessionInUrl:true}
})
function OpenDashboard({to}){
  useEffect(()=>{location.replace(to)},[to])
  return <a className="quiet" href={to}>Opening your dashboard…</a>
}
const callback=location.origin+'/'
const resume='settleroo-phase1-return'
const validRoute=hash=>/^#\/(resident\/[0-9a-f.-]+|practice|account|founder(?:\?view=(?:interviews|setup))?|signin(?:\?[^#]*)?)$/.test(hash)
const keepRoute=()=>{
  sessionStorage.removeItem(resume)
  if(validRoute(location.hash))sessionStorage.setItem(resume,location.hash)
}
export async function signOut(){
  sessionStorage.removeItem(resume)
  const {error}=await client.auth.signOut({scope:'local'})
  if(error){alert('Sign out failed. Check your connection and try again.');return}
  sessionStorage.removeItem('phase1-recover')
  location.replace('/')
}
export async function authenticated(path,options){
  const {data:{session}}=await client.auth.getSession()
  if(!session)throw Error('Please sign in again.')
  const response=await fetch(path,{...options,headers:{...options.headers,Authorization:'Bearer '+session.access_token}})
  if(response.status===401)throw Error('Session unavailable. Please sign out, confirm your email and sign in again.')
  return response
}
const titles={login:'Welcome back',signup:'Create an account',forgot:'Reset your password',update:'Choose a new password'}
function Login({recover,finish}){
  const [magic,setMagic]=useState(false)
  const [mode,setMode]=useState(recover?'update':'login')
  const [email,setEmail]=useState(''),[pass,setPass]=useState(''),[confirm,setConfirm]=useState('')
  const [note,tell]=useState(''),[error,fail]=useState(''),[busy,lock]=useState(false)
  const change=v=>{setMode(v);setMagic(false);setPass('');setConfirm('');tell('');fail('')}
  useEffect(()=>{if(recover)change('update')},[recover])
  async function submit(e,google=false){
    e.preventDefault()
    if(busy)return
    lock(true);fail('');tell('');keepRoute()
    try{
      const auth=client.auth,input={email:email.trim(),password:pass}
      let result
      if(google)result=await auth.signInWithOAuth({provider:'google',options:{redirectTo:callback}})
      else if(mode==='login'&&magic)result=await auth.signInWithOtp({email:input.email,options:{emailRedirectTo:callback}})
      else if(mode==='login')result=await auth.signInWithPassword(input)
      else if(mode==='signup')result=await auth.signUp({...input,options:{emailRedirectTo:callback}})
      else if(mode==='forgot')result=await auth.resetPasswordForEmail(input.email,{redirectTo:callback})
      else{
        if(pass!==confirm)return fail('The two passwords must match.')
        result=await auth.updateUser({password:pass})
      }
      if(result.error){
        if(result.error.status===429)return fail('Too many attempts. Wait before trying again.')
        if(result.error.code==='email_not_confirmed')return fail('Confirm your email, then sign in.')
        return fail(mode==='login'?'Check your sign-in details or use the same method you used for Settleroo.':'Could not finish this step. Check your details and try again.')
      }
      if(google)return
      if(mode==='update'){sessionStorage.removeItem('phase1-recover');finish();return}
      if(mode==='forgot'||mode==='signup'||magic){
        change('login')
        tell('If eligible, you’ll receive an email. Open the link in this browser on this device. Check spam before requesting another link.')
      }
    }catch{fail('Check your connection and try again.')}
    finally{lock(false)}
  }
  return <div className="beta">
    <header><div className="wrap spread"><a className="brand" href="/"><span><Layers size={22}/></span>Settleroo <em>Beta</em></a>
      {!recover&&<nav className="tools"><a className="quiet" href="#/demo">Try the demo</a></nav>}</div></header>
    <main className="wrap"><div className="welcome">
      <div className="column"><p className="eyebrow">{combined?"Landlord sign-in":"Private beta"}</p>
        <h1>One statement.<br/>Every bill explained.</h1>
        <p className="lead">Review utilities, split a shared home’s costs and track each resident’s balance.</p>
        <div className="feature column"><b>Harbour House · Alex’s example</b>
          {[['Electricity · Alinta Energy','$60.00'],['Gas · Sumo','$40.00'],['Internet · Aussie Broadband','$30.00']].map(([n,v])=><div className="spread" key={n}><span>{n}</span><b>{v}</b></div>)}
          <div className="spread total"><b>One monthly statement</b><strong>$130.00</strong></div>
        </div>
      </div>
      <form onSubmit={submit} className="panel column start">
        <h2>{titles[mode]}</h2>
        <small>{mode==='forgot'||mode==='update'?'Changing your password also changes your Settleroo login.':!combined?'You need an invitation to save a practice home.':location.hash.startsWith('#/resident/')?'Sign in to open your private practice statement.':location.hash.startsWith('#/practice')?'Use your usual account to open Practice. An invitation is needed the first time.':mode==='signup'?'Use an email you control. You can try the demo before adding a real property.':'Use the same email you used for your properties and bills.'}</small>
        {note&&<p className="notice" role="status">{note}</p>}
        {error&&<p className="warning" role="alert">{error}</p>}
        {mode==='login'&&<button type="button" className="ui-action btn-secondary" disabled={busy} onClick={e=>submit(e,true)}>Continue with Google</button>}
        {mode!=='update'&&<label>Email<input required type="email" autoComplete="email" className="input-field" value={email} onChange={e=>setEmail(e.target.value)}/></label>}
        {mode!=='forgot'&&!magic&&<label>{mode==='login'?'Password':'New password · at least 12 characters'}<input required type="password" minLength={mode==='login'?1:12} autoComplete={mode==='login'?'current-password':'new-password'} className="input-field" value={pass} onChange={e=>setPass(e.target.value)}/></label>}
        {mode==='update'&&<label>Confirm new password<input required type="password" autoComplete="new-password" className="input-field" value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>}
        <button disabled={busy} className="ui-action btn-primary">{busy?'Please wait…':({login:magic?'Send sign-in link':'Sign in',signup:'Create account',forgot:'Send recovery link',update:'Save password'})[mode]}</button>
        {mode==='login'&&combined&&<button type="button" className="quiet" disabled={busy} onClick={()=>{setMagic(!magic);setPass('');fail('');tell('')}}>{magic?'Use my password':'Email me a sign-in link'}</button>}
        <div className="spread">{mode==='login'?<><button type="button" disabled={busy} className="quiet" onClick={()=>change('forgot')}>Forgot password?</button><button type="button" disabled={busy} className="quiet" onClick={()=>change('signup')}>Create account</button></>:<button type="button" className="quiet" disabled={busy} onClick={()=>recover?signOut():change('login')}>Back to sign in</button>}</div>
      </form>
    </div></main><footer className="wrap"><ShieldCheck size={18}/> Use the demo to try Settleroo with fictional data.</footer>
  </div>
}
export function Auth({children}){
  const {pathname,search}=useLocation()
  const [user,setUser]=useState(undefined),[recover,setRecover]=useState(sessionStorage.getItem('phase1-recover')==='yes')
  const [invalid,flag]=useState(/(?:[?#&])error(?:_code)?=/.test(location.search+location.hash))
  useEffect(()=>{
    const {data}=client.auth.onAuthStateChange((event,session)=>{
      if(event==='PASSWORD_RECOVERY'){sessionStorage.setItem('phase1-recover','yes');setRecover(true)}
      if(!session){sessionStorage.removeItem('phase1-recover');setRecover(false)}
      setUser(session?.user.id||null)
      if(session&&event!=='PASSWORD_RECOVERY'){
        const back=sessionStorage.getItem(resume)
        if(back){
          sessionStorage.removeItem(resume)
          if(validRoute(back)&&location.hash!==back&&(!location.hash||location.hash==='#/'))location.hash=back
        }
      }
      if(!session&&new URLSearchParams(location.search).has('code'))flag(true)
    })
    return ()=>data.subscription.unsubscribe()
  },[])
  if(user===undefined)return <div className="beta"><main className="wrap">Checking your session…</main></div>
  if(invalid)return <div className="beta"><main className="wrap"><p className="warning">That sign-in link could not be verified. Open a fresh link in the same browser that requested it.</p><a className="quiet" href="/#/signin">Return to sign in</a></main></div>
  if(!recover && (['/how-it-works','/faq','/plans'].includes(pathname)||(!user&&pathname==='/')))return <Landing section={pathname.slice(1)} signedIn={!!user}/>
  if(combined&&user&&!recover&&(pathname==='/'||pathname==='/signin')){
    // OAuth can restore a practice link before HashRouter observes the change.
    if(location.hash.startsWith('#/')&&location.hash.slice(1).split('?')[0]!==pathname)return null
    return <OpenDashboard to={destination(search)}/>
  }
  if(user&&!recover&&pathname==='/signin')return <Navigate to="/" replace/>
  if(!user||recover)return <Login recover={recover} finish={()=>{setRecover(false);location.replace('/')}}/>
  return <React.Fragment key={user}>{children}</React.Fragment>
}
