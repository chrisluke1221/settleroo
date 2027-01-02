export function changeRequest(t,mode,row,form,cents){
  const common={tenant:t.id,version:t.updated_at,action:mode,confirmed:true}
  if(row)return {...common,split:row.split.id,paid:row.owed-row.remaining,owed:row.owed,
    ...(row.split.payment_reported_at?{property:t.property_id,reported:row.split.payment_reported_at}:{}),
    ...(mode==='dismiss'?{}:{cents,day:form.day})}
  return {...common,day:mode==='schedule'?form.from:form.day,frequency:form.frequency,cents,
    rates:t.rates.map(r=>[r.id,r.amount_cents,r.frequency,r.effective_from,r.effective_to])}
}
export function issueRequest(form,item,preview){
  return {confirmed:true,property:form.property,version:preview.place.updated_at,kind:form.billType,
    supplier:form.supplier.trim(),start:form.periodStart,end:form.periodEnd,due:preview.deadline,
    debit:form.directDebitDate||null,providerDue:form.providerDueDate||null,issue:form.providerIssueDate||null,
    digest:item.digest,draft:item.remote,cents:preview.cents,
    shares:preview.shares.map(({tenant_id,owed_amount,percentage,person_days,occupancy_start,occupancy_end})=>
      ({tenant_id,owed_amount,percentage,person_days,occupancy_start,occupancy_end}))}
}
export function remoteDraft(row){
  const s=row.summary
  const [periodStart='',periodEnd='']=(s.period||'').split(' – ')
  return {id:row.id,remote:row.id,originalProperty:row.property_id,flags:['Forwarded email. Check the original and supply address.',...s.flags],hits:[],
    form:{property:row.property_id,supplier:s.provider,billType:s.service,periodStart,periodEnd,
      amount:s.amount||'',directDebitDate:s.debit,providerDueDate:s.due,providerIssueDate:s.issue,dueDate:null}}
}
export function gateway(session,base,key,request=fetch){
  async function call(path,body,method=body?'POST':'GET'){
    const response=await request(base+path,{method,redirect:'error',credentials:'omit',cache:'no-store',
      signal:AbortSignal.timeout(25000),headers:{apikey:key,Authorization:'Bearer '+session.access_token,
        'Content-Type':'application/json',Prefer:'return=representation'},body:body?JSON.stringify(body):undefined})
    if(!response.ok)throw Error('Refresh and check the latest records before retrying.')
    return response.json()
  }
  return {
    action:(name,p)=>call('/rest/v1/rpc/workspace_'+name,{p}),
    drafts:()=>call('/rest/v1/utility_drafts?select=id,property_id,summary&state=eq.pending&order=received_at.desc'),
    archive:id=>call('/rest/v1/utility_drafts?id=eq.'+encodeURIComponent(id)+'&state=eq.pending',{state:'archived'},'PATCH'),
    addresses:()=>call('/rest/v1/utility_inboxes?select=property_id,address_key'),
    activate:property_id=>call('/rest/v1/utility_inboxes',{property_id}),
    send:p=>call('/functions/v1/send-statement',p)
  }
}
