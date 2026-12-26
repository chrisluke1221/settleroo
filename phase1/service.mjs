import {research} from './research.mjs'
import {requireThat as check,id,day,validateBill,homeDetails,activeBills,preview,remaining,money} from './scripts/design/ledger.mjs'
import {cents} from './scripts/design/statements.mjs'
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
const missing=()=>json({error:'This statement link is unavailable, expired or already assigned to another account.'},404)
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('')
const profile=x=>{const name=typeof x==='string'?x.trim():'';check(name&&name.length<=50,'Choose a workspace name.');return name}
function visible(state){
  if(!state)return null
  const {key,...safe}=state
  return {...safe,homes:state.homes.map(h=>({...h,statements:h.statements.map(({grant,...s})=>({...s,expires:grant?.until,opened:!!grant?.reader}))}))}
}
function personal(s){
  const {grant,personId,batch,...safe}=s
  return safe
}
function audit(state,message,home){
  state.events.unshift({time:new Date().toISOString(),message,home:home?.name||''})
}
function report(s){
  check(remaining(s)>0&&!s.reported,'Nothing new to report.')
  s.reported=true
}
async function change(state,a){
  const home=state.homes.find(h=>h.id===a.home)
  if(a.action==='home'){
    check(home||(!a.home&&state.homes.length<10),'Select a saved property or create up to ten homes.')
    const value=homeDetails({...a.value,id:home?.id||id()},state.homes,!home&&a.setup===true)
    if(value.mode==='expense')value.people=[]
    if(home){
      if(home.mode!==value.mode){
        check(home.mode==='expense'&&value.mode==='share'&&!home.statements.length,'Keep the existing billing arrangement.')
        check(!home.bills.length||a.convert===true,'Review the saved expenses before switching.')
      }
      Object.assign(home,value)
    }else state.homes.push({...value,bills:[],statements:[]})
    audit(state,home?'Household updated':'Home added',value)
    return {home:value.id}
  }
  check(home,'Property unavailable. Refresh the workspace.')
  if(a.action==='add'||a.action==='edit'){
    check(a.checked===true,'Verify charges against your source first.')
    check(Array.isArray(a.items)&&a.items.length>0&&a.items.length<=4,'Select up to four charges.')
    const prior=a.action==='edit'&&home.bills.find(b=>b.id===a.bill&&!b.batch)
    check(a.action==='add'||(prior&&a.items.length===1),'Only a draft can be changed.')
    for(const raw of a.items){
      const b=validateBill({...raw,id:prior?prior.id:id()},home)
      check(!b.digest||!state.homes.some(h=>h.id!==home.id&&h.bills.some(old=>old.digest===b.digest)),'This file already belongs to a different home.')
      if(prior)home.bills[home.bills.indexOf(prior)]=b
      else home.bills.push(b)
      audit(state,(prior?'Updated ':'Added ')+b.billType+' · '+b.supplier+' · '+money(cents(b.amount)),home)
    }
  }else if(a.action==='remove'){
    const index=home.bills.findIndex(b=>b.id===a.bill&&!b.batch)
    check(index>=0,'Only a draft can be removed.')
    audit(state,'Removed '+home.bills[index].billType+' draft',home)
    home.bills.splice(index,1)
  }else if(a.action==='issue'){
    check(a.checked===true,'Confirm recipients and amounts first.')
    const batch=id(),groups=preview(home,a.due)
    check(JSON.stringify(a.totals)===JSON.stringify(groups.map(g=>[g.personId,g.total])),'Amounts changed. Review the statement again.')
    for(const b of activeBills(home))b.batch=batch
    for(const g of groups){
      const ref='SR-'+id().slice(0,8).toUpperCase()
      check(!state.homes.some(h=>h.statements.some(s=>s.ref===ref)),'Please try preparing the statement again.')
      home.statements.unshift({...g,batch,ref,issued:day(),receipts:[]})
      audit(state,'Created '+ref+' · '+g.name+' · '+money(g.total),home)
    }
  }else{
    const s=home.statements.find(v=>v.ref===a.ref)
    check(s,'Statement unavailable.')
    if(a.action==='receipt'){
      check(a.checked===true&&typeof a.amount==='string'&&/^\d{1,9}(\.\d{1,2})?$/.test(a.amount),'Confirm the new amount received.')
      const n=cents(a.amount)
      check(n>0&&n<=remaining(s),'Use a positive amount up to the remaining balance.')
      s.paid+=n;s.reported=false;s.receipts.push({amount:n,date:day()})
      audit(state,'Confirmed '+money(n)+' · '+s.ref,home)
    }else if(a.action==='link'){
      const code=id()
      s.grant={digest:await hash(code),until:Date.now()+7*86400000}
      audit(state,'New access link · '+s.ref,home)
      return {token:state.key+'.'+code}
    }else if(a.action==='revoke'){
      delete s.grant
      audit(state,'Access revoked · '+s.ref,home)
    }else check(false,'Unsupported action.')
  }
  return {}
}
async function save(db,lookup,revision,state){
  const snapshot=JSON.stringify(state)
  check(new TextEncoder().encode(snapshot).length<=750000,'Beta storage limit reached. Export your history before adding more records.')
  return db.save(lookup,revision,state)
}
const conflict=()=>json({error:'Your workspace changed in another tab. Refresh to check the latest entries before trying again.'},409)
async function resident(a,user,db){
  if(typeof a.token!=='string'||!/^([a-f0-9-]{36})\.([a-f0-9-]{36})$/.test(a.token))return missing()
  const [key,code]=a.token.split('.')
  const row=await db.load(key)
  if(!row)return missing()
  const state=row.snapshot,digest=await hash(code)
  const home=state.homes.find(h=>h.statements.some(s=>s.grant?.digest===digest))
  const s=home?.statements.find(s=>s.grant?.digest===digest)
  if(!s||s.grant.until<=Date.now()||s.grant.reader&&s.grant.reader!==user)return missing()
  let write=false
  if(!s.grant.reader){
    if(a.action!=='claim')return json({claim:true})
    s.grant.reader=user;write=true
    audit(state,'Private statement opened · '+s.ref,home)
  }else if(a.action==='report'){
    check(s.paid===a.paid,'The balance changed. Refresh the statement first.')
    report(s);write=true
    audit(state,'Resident reported a transfer · '+s.ref,home)
  }else if(!['read','claim'].includes(a.action))return missing()
  if(write&&!await save(db,key,row.revision,state))return conflict()
  return json({statement:personal(s)})
}
export async function api(request,db,user){
  const url=new URL(request.url)
  if(!user)return json({error:'Sign in again to open the beta.'},401)
  const portal=url.pathname==='/api/resident'
  if(request.method!=='GET'&&request.method!=='POST'||portal&&request.method!=='POST')return json({},405)
  try{
    let a
    if(request.method==='POST'){
      if(request.headers.get('origin')!==url.origin||request.headers.get('content-type')!=='application/json')return json({},403)
      if(Number(request.headers.get('content-length'))>50000)return json({},413)
      const bytes=await request.arrayBuffer()
      if(bytes.byteLength>50000)return json({},413)
      a=JSON.parse(new TextDecoder().decode(bytes))
      if(portal)return await resident(a,user,db)
    }
    if(['/api/feedback','/api/founder'].includes(url.pathname))return await research(request,db,a)
    let row=await db.load(null)
    if(!row&&a?.action==='enrol'){
      const token=String(a.invite||'').trim()
      if(!/^[a-f0-9]{40}$/.test(token)||!await db.enrol(token))return json({error:'This invitation has expired or is already in use.'},403)
      row=await db.load(null)
    }
    if(!row)return json({invite:true},request.method==='GET'?200:403)
    if(a?.action==='enrol')return json({state:visible(row.snapshot),revision:row.revision})
    const revision=row?.revision||0
    let state=row?row.snapshot:null
    if(request.method==='GET')return json({revision,state:visible(state)})
    if(a?.revision!==revision)return conflict()
    let result={}
    if(a.action==='join'){
      check(!state&&a.agree===true,'Confirm the beta conditions to start.')
      state={key:id(),name:profile(a.name),homes:[],events:[]}
      audit(state,'Private workspace created')
    }else if(a.action==='erase'){
      check(state&&a.confirm==='DELETE','Type DELETE to remove beta data.')
      state=null
    }else{
      check(state,'Create a workspace first.')
      result=await change(state,a)
    }
    if(!await save(db,null,revision,state))return conflict()
    return json({revision:revision+1,state:visible(state),...result})
  }catch(e){
    if(e.code==='42501')return json({error:'Access unavailable for this account.'},403)
    if(e instanceof RangeError)return json({error:e.message},422)
    if(e instanceof SyntaxError||e instanceof TypeError)return json({error:'Check the supplied fields.'},400)
    return json({error:'Could not complete that change. Refresh to check saved records.'},503)
  }
}
