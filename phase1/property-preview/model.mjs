const zone = 'Australia/Melbourne'
const clock = new Intl.DateTimeFormat('en-CA', { timeZone:zone, year:'numeric',month:'2-digit',day:'2-digit' })
export function local(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return ''
  const p = Object.fromEntries(clock.formatToParts(new Date(value)).map(x=>[x.type,x.value]))
  return [p.year,p.month,p.day].join('-')
}
export const today = () => local(new Date().toISOString())
export const days = (start,end) => Math.round((Date.parse(end)-Date.parse(start))/86400000)
export function cents(amount) {
  const result = Math.round(Number(amount)*100)
  if (!Number.isSafeInteger(result) || amount==null) throw Error('Incomplete amount')
  return result
}
export const sum = (rows,read) => rows.reduce((n,row)=>n+read(row),0)
const eligible = row => row.due && row.created && row.created<=row.due &&
  row.paid && row.paid>=row.created && row.split.status==='paid' &&
  !row.forward && !row.carry && !row.bill.warning && !row.bill.needs_reissue
export function timing(rows,asOf) {
  const since = String(Number(asOf.slice(0,4))-1)+asOf.slice(4)
  const byDate = new Map()
  let missing = 0
  for (const row of rows) {
    if (!row.due) { missing++; continue }
    if (row.due<=since || row.due>=asOf) continue
    if (!byDate.has(row.due)) byDate.set(row.due,[])
    byDate.get(row.due).push(row)
  }
  const late=[],checked=[]
  let excluded=0, open=0
  for (const [date,group] of byDate) {
    if (group.some(r=>r.remaining>0)) { open++; continue }
    if (group.some(r=>!eligible(r) || r.paid>asOf)) { excluded++; continue }
    checked.push(date)
    if (group.some(r=>r.paid>date)) late.push(date)
  }
  return {late:late.sort().reverse(),checked,excluded,open,missing}
}
export function summary(rows) {
  const open = rows.filter(r=>r.remaining>0)
  const outstanding = sum(open,r=>r.remaining)
  const overdue = sum(open.filter(r=>r.overdue),r=>r.remaining)
  const undated = sum(open.filter(r=>!r.due),r=>r.remaining)
  const latest = open.map(r=>r.due).filter(Boolean).sort()[0]
  const status = overdue?'Overdue':undated?'No due date':outstanding?'Upcoming':
    !rows.length?'No charges':rows.some(r=>r.bill.warning||r.bill.needs_reissue)?'Check bills':'Paid up'
  return {outstanding,overdue,undated,latest,status}
}
export function portfolio(source,asOf=today()) {
  const properties = new Map(source.properties.map(p=>[p.id,{...p,bills:[],people:[]}]))
  const tenants = new Map(),bills = new Map()
  for (const t of source.tenants) {
    const property=properties.get(t.property_id)
    if(!property) throw Error('Incomplete property')
    const rates=(source.rent_rates||[]).filter(r=>r.tenant_id===t.id).sort((a,b)=>a.effective_from.localeCompare(b.effective_from))
    const person={...t,tenancyStatus:t.status,property,rows:[],rates}
    tenants.set(t.id,person)
    property.people.push(person)
  }
  for(const b of source.bills){
    const property=properties.get(b.property_id)
    if(!property) throw Error('Incomplete property')
    const bill={...b,total:cents(b.total_amount),month:b.billing_period_end.slice(0,7),rows:[]}
    bills.set(b.id,bill)
    if(b.status!=='draft') property.bills.push(bill)
    else if(tenants.has(b.tenant_id))tenants.get(b.tenant_id).hasDraft=true
  }
  const rows=[]
  for(const split of source.bill_splits){
    const bill=bills.get(split.bill_id),person=tenants.get(split.tenant_id)
    if(!bill||!person||person.property_id!==bill.property_id) throw Error('Incomplete ledger')
    if(bill.status==='draft'){person.hasDraft=true;continue}
    const owed=cents(split.owed_amount),carry=cents(split.carried_over_amount??0)
    const forward=!!split.carried_forward_into_split_id
    const remaining=forward||split.status==='paid'?0:Math.max(0,owed-cents(split.amount_paid??0))
    const due=bill.due_date
    const row={split,bill,person,owed,carry,forward,remaining,due,created:local(split.created_at),
      paid:local(split.paid_at),overdue:Boolean(remaining&&due&&due<asOf)}
    rows.push(row)
    person.rows.push(row)
    bill.rows.push(row)
  }
  const bySplit=new Map(rows.map(r=>[r.split.id,r]))
  for(const r of rows){
    if(r.forward&&bySplit.get(r.split.carried_forward_into_split_id)?.person!==r.person)r.bill.warning=true
  }
  const people=[...tenants.values()]
  for(const p of properties.values()){
    p.bills.sort((a,b)=>b.billing_period_end.localeCompare(a.billing_period_end))
    for(const bill of p.bills) {
      bill.warning=!!bill.warning||sum(bill.rows,r=>r.owed-r.carry)!==bill.total
    }
    p.warnings=p.bills.filter(b=>b.warning||b.needs_reissue)
  }
  for(const t of people) {
    t.rows.sort((a,b)=>b.bill.billing_period_end.localeCompare(a.bill.billing_period_end))
    Object.assign(t,summary(t.rows),{history:timing(t.rows,asOf)})
  }
  people.sort((a,b)=>b.overdue-a.overdue||b.outstanding-a.outstanding||a.name.localeCompare(b.name))
  return {properties:[...properties.values()].sort((a,b)=>a.name.localeCompare(b.name)),people,rows,asOf}
}
