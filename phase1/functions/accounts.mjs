import {createClient} from '@supabase/supabase-js'
import {createHash,randomBytes} from 'node:crypto'
import {getDeployStore} from '@netlify/blobs'
import {api} from '../service.mjs'

const reply=(status,error)=>Response.json({error},{status,headers:{'Cache-Control':'private, no-store'}})
export async function handle(req,{url,key,bridge,makeClient=createClient}){
  const path=new URL(req.url).pathname
  if(!['/api/workspace','/api/resident','/api/health','/api/feedback','/api/founder'].includes(path))return reply(404,'Unknown route.')
  if(!url||!key||!bridge)return reply(503,'Preview configuration is incomplete.')
  if(path==='/api/health')return Response.json({status:'configured',fingerprint:createHash('sha256').update(bridge).digest('hex')},{headers:{'Cache-Control':'no-store'}})
  const token=req.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1]
  if(!token)return reply(401,'Please sign in again.')
  try{
    const client=makeClient(url,key,{auth:{autoRefreshToken:false,persistSession:false,detectSessionInUrl:false},
      global:{headers:{Authorization:'Bearer '+token,'x-settleroo-preview':bridge}}})
    const {data,error}=await client.auth.getUser(token)
    if(error||!data?.user?.id||!data.user.email_confirmed_at)return reply(401,'Please confirm your email and sign in again.')
    const call=async(action,params)=>{
      const {data,error}=await client.rpc('settleroo_beta_store',{p_action:action,...params})
      if(error){console.error('phase1.storage',action,error.code||'unavailable');throw Error('workspace unavailable')}
      return data
    }
    return await api(req,{
      research:async(action,value)=>{
        const {data,error}=await client.rpc('settleroo_beta_research',{p_action:action,p_input:value})
        if(error)throw Object.assign(Error('Research unavailable'),{code:error.code})
        return data
      },
      load:key=>call('load',{p_lookup:key}),
      enrol:token=>call('enrol',{p_invite:token}),
      save:(key,revision,state)=>call('save',{p_lookup:key,p_revision:revision,p_state:state})
    },data.user.id)
  }catch{console.error('phase1.auth unavailable');return reply(503,'The beta is temporarily unavailable. Please retry.')}
}
// The operator pins the verified draft's fingerprint in the private schema.
// Each new deploy needs independent activation. Never accept credentials from the client.
export async function deployBridge(store,init){
  const key='preview-v1'
  let value=await store.get(key)
  if(value===null && init){
    await store.set(key,randomBytes(32).toString('hex'),{onlyIfNew:true})
    value=await store.get(key)
  }
  if(!/^[0-9a-f]{64}$/.test(value))throw Error('Preview not initialised')
  return value
}
export default async function accounts(req){
  try{
    const init=req.method==='GET' && new URL(req.url).pathname==='/api/health'
    const bridge=await deployBridge(getDeployStore({name:'settleroo-phase1',consistency:'strong'}),init)
    return await handle(req,{url:process.env.REACT_APP_SUPABASE_URL,key:process.env.REACT_APP_SUPABASE_ANON_KEY,bridge})
  }catch{
    console.error('phase1.config unavailable')
    return reply(503,'Private preview unavailable.')
  }
}
export const config={path:'/api/*'}
