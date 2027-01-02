// Read path only. No embeds, provider tokens, contact details or bill links.
const columns={
  properties:'id,name,address,updated_at',
  tenants:'id,name,room,number_of_occupants,status,property_id,move_in_date,move_out_date,updated_at',
  rent_rates:'id,tenant_id,amount_cents,frequency,effective_from,effective_to',
  bills:'id,property_id,bill_type,total_amount,billing_period_start,billing_period_end,due_date,status,needs_reissue',
  bill_splits:'id,bill_id,tenant_id,occupancy_days,number_of_occupants,percentage,owed_amount,amount_paid,carried_over_amount,carried_forward_into_split_id,status,paid_at,created_at'
}
export async function readPortfolio(session,base,publicKey,signal,request=fetch,integrated=false) {
  if(!session?.user?.id||!session.access_token)throw Error('Sign in first')
  const owner=session.user.id
  const fields=integrated?{...columns,bill_splits:columns.bill_splits+',payment_reported_at',tenants:columns.tenants+',closed_without_date_at',bills:columns.bills+',bill_types,tenant_id',
    workspace_imports:'id,supplier,fingerprint,debit_date,provider_due,issue_date',
    workspace_statements:'id,tenant_id,property_id,period,accepted_at'}:columns
  async function load(table) {
    const result=[],ids=new Set()
    let count
    do {
      const url=new URL('/rest/v1/'+table,base)
      url.search=new URLSearchParams({select:fields[table]+',landlord_id',landlord_id:'eq.'+owner,
        order:'id.asc',limit:500,offset:result.length})
      const response=await request(url.href,{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',signal,
        headers:{apikey:publicKey,Authorization:'Bearer '+session.access_token,Prefer:'count=exact'}})
      if(!response.ok)throw Error('Could not read records')
      const batch=await response.json()
      const range=response.headers.get('content-range')?.match(/\/(\d+)$/)
      if(!range||!Array.isArray(batch))throw Error('Missing count')
      const size=Number(range[1])
      if((count!==undefined&&size!==count)||(!batch.length&&size)||result.length+batch.length>size)throw Error('Changed during read')
      count=size
      for(const row of batch) {
        if(!row.id||row.landlord_id!==owner||ids.has(row.id))throw Error('Unexpected record')
        ids.add(row.id)
        result.push(row)
      }
    }while(result.length<count)
    return [table,result]
  }
  const source=Object.fromEntries(await Promise.all(Object.keys(fields).map(load)))
  if(integrated){
    const imports=new Map(source.workspace_imports.map(r=>[r.id,r]))
    for(const b of source.bills){
      const row=imports.get(b.id)
      if(row)Object.assign(b,{supplier:row.supplier,digest:row.fingerprint})
    }
  }
  return source
}
