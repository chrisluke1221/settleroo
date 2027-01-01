// This endpoint has no access to user-supplied mail content or recipient
// overrides. The owner RPC rechecks the exact snapshot before dispatch.
export async function handle(req:Request,env:Record<string,string>,send:typeof fetch=fetch){
  const origin='https://settleroo.netlify.app'
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, prefer',
    'Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'}
  const stop=(status:number)=>new Response(null,{status,headers})
  if(req.headers.get('origin')!==origin)return stop(403)
  if(req.method==='OPTIONS')return stop(204)
  if(req.method!=='POST')return stop(405)
  if(env.WORKSPACE_DELIVERY!=='enabled'||!env.WORKSPACE_FROM||!env.RESEND_API_KEY||
    !env.SUPABASE_URL||!env.SUPABASE_ANON_KEY||!env.SUPABASE_SERVICE_ROLE_KEY)return stop(503)
  const token=req.headers.get('authorization')||''
  if(!/^Bearer [^ ]+$/.test(token))return stop(401)
  const post=(url:string,auth:string,key:string,body:unknown,extra={})=>send(url,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(6500),
    headers:{'Content-Type':'application/json',Authorization:auth,...(key?{apikey:key}:{}),...extra},
    body:JSON.stringify(body)
  })
  try{
    const raw=await req.text()
    if(raw.length>65536)return stop(413)
    const {tenant,month,property,confirmed,review}=JSON.parse(raw)
    if(confirmed!==true||!review||!tenant||!property||!month)return stop(400)
    const rpc=env.SUPABASE_URL+'/rest/v1/rpc/workspace_'
    const prepared=await post(rpc+'statement',token,env.SUPABASE_ANON_KEY,{p:{tenant,month,property,confirmed,review}})
    if(!prepared.ok)return stop(409)
    const {id,to,subject,text}=await prepared.json()
    if(!id||!to||!text||!subject||/[\r\n]/.test(subject)||typeof to!=='string'||/[\s,;<>]/.test(to))return stop(409)
    const mail=await post('https://api.resend.com/emails','Bearer '+env.RESEND_API_KEY,'',
      {from:env.WORKSPACE_FROM,to:[to],subject,text},{'Idempotency-Key':'statement/'+id})
    if(!mail.ok)return stop(502)
    const provider=(await mail.json()).id
    if(!provider)return stop(502)
    const service=env.SUPABASE_SERVICE_ROLE_KEY
    const logged=await post(rpc+'accepted','Bearer '+service,service,{p_id:id,p_provider:provider})
    if(!logged.ok)return stop(502)
    return Response.json({accepted:true},{headers})
  }catch{return stop(502)}
}
