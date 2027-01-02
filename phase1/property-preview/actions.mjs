export const fields={
  properties:{name:'Property name',address:'Property address'},
  tenants:{name:'Tenant name',room:'Room label'}
}
export const limit=key=>key==='address'?300:100

export function correction(table,original,values){
  if(!Object.hasOwn(fields,table)||!original?.id)throw Error('Unknown record')
  const patch={}
  for(const [key,value] of Object.entries(values)){
    if(!Object.hasOwn(fields[table],key)||typeof value!=='string')throw Error('Unexpected detail')
    const clean=value.trim()
    if(clean===original[key])continue
    if(!clean||clean.length>limit(key)||/[<>\u0000-\u001f\u007f]/.test(clean))
      throw Error('Check '+fields[table][key].toLowerCase()+' and use plain text.')
    patch[key]=clean
  }
  return patch
}

// Only explicitly approved metadata. The timestamp prevents stale previews overwriting corrections.
export async function persist(session,base,key,table,row,values,request=fetch){
  const owner=session?.user?.id
  const changes=correction(table,row,values)
  if(!owner||row.landlord_id!==owner||!row.updated_at||!session.access_token||!Object.keys(changes).length)
    throw Error('Refresh to review the latest details.')
  const url=new URL('/rest/v1/'+table,base)
  url.search=new URLSearchParams({id:'eq.'+row.id,landlord_id:'eq.'+owner,updated_at:'eq.'+row.updated_at,
    select:['id','landlord_id','updated_at',...Object.keys(fields[table])].join(',')})
  const response=await request(url.href,{method:'PATCH',credentials:'omit',redirect:'error',cache:'no-store',
    headers:{apikey:key,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json',Prefer:'return=representation'},
    body:JSON.stringify(changes),signal:AbortSignal.timeout(20000)})
  if(!response.ok)throw Error('Save unavailable')
  const result=await response.json()
  if(!Array.isArray(result)||result.length!==1||result[0].id!==row.id||result[0].landlord_id!==owner||
    !result[0].updated_at||!Object.keys(changes).every(k=>result[0][k]===changes[k]))
    throw Error('Unconfirmed save')
  return {...changes,updated_at:result[0].updated_at}
}

const money=n=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(n/100)
const date=d=>new Date(d+'T00:00Z').toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
const monthName=m=>new Date(m+'-01T00:00Z').toLocaleDateString('en-AU',{month:'long',year:'numeric',timeZone:'UTC'})
const title=b=>b.bill_type[0].toUpperCase()+b.bill_type.slice(1)

// Derive the audience and all included lines from one person, never from a screen selection.
export function message(person,asOf,month){
  const reminder=!month
  const rows=person.rows.filter(r=>reminder?r.overdue&&!r.split.payment_reported_at:r.bill.month===month&&r.bill.bill_type!=='rent')
  if(!rows.length)return null
  const property=person.property
  const blocked=rows.some(r=>r.person!==person||r.bill.property_id!==person.property_id||r.bill.warning||r.bill.needs_reissue)
    ||(!reminder&&property.warnings.some(b=>b.bill_type!=='rent'&&b.month===month))
  if(blocked)return {blocked:true}
  const total=rows.reduce((n,r)=>n+r.remaining,0)
  const subject=reminder?'Payment reminder · '+property.name:monthName(month)+' utilities · '+property.name
  const details=rows.map(r=>{
    const b=r.bill
    const status=r.split.payment_reported_at?'Transfer reported · Awaiting confirmation':r.forward?'Moved to a later bill':!r.remaining?'Settled':money(r.remaining)+' remaining'
    const due=r.due?'Due '+date(r.due):'No due date recorded'
    const paid=r.owed-r.remaining
    return [title(b)+(b.supplier?' · '+b.supplier:'')+' · '+date(b.billing_period_start)+' – '+date(b.billing_period_end),
      'Your share '+money(r.owed-r.carry)+(r.carry?' + '+money(r.carry)+' carried in':'')+
      (paid>0&&!r.forward&&r.remaining?' · '+money(paid)+' paid':''),
      status+' · '+due].join('\n')
  })
  const body=['Hi '+person.name+',',property.address+' · '+person.room,
    reminder?'A quick reminder about the overdue charges below.':'Here are your utility charges for periods ending in '+monthName(month)+'.',
    ...details,(reminder?'Overdue':'Remaining on this statement')+' as of '+date(asOf)+' · '+money(total)+' AUD',
    total?'If you’ve already paid, please let me know so I can check my records.':'Nothing to pay on this statement.'].join('\n\n')
  return {subject,body,property:property.id,month,key:JSON.stringify([person.id,month||'overdue',rows.map(r=>r.split.id).sort()]),total:money(total),count:rows.length}
}
