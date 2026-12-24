import {localDay,plusDays,utilities} from './local/cycles.mjs'
import {allocation} from './flow.mjs'

export const cents=n=>Math.round(Number(n||0)*100)
export const outstanding=s=>s.status==='paid'||s.carried_forward_into_split_id?0:Math.max(0,cents(s.owed_amount)-cents(s.amount_paid))
export const title=t=>t.charAt(0).toUpperCase()+t.slice(1)
export const total=(lines,amount=outstanding)=>lines.reduce((n,{s})=>n+amount(s),0)
const order=(a,b)=>a.b.due_date.localeCompare(b.b.due_date)||a.b.billing_period_end.localeCompare(b.b.billing_period_end)||a.b.bill_type.localeCompare(b.b.bill_type)
const recipient=b=>JSON.stringify([b.payee?.type,b.payee?.name,b.payee?.value])
export function readyLines(account,place){
  const bills=new Map(account.bills.filter(b=>b.property_id===place.id&&utilities.includes(b.bill_type)&&b.billing_period_start&&b.billing_period_end&&b.due_date).map(b=>[b.id,b]))
  return account.billSplits.filter(s=>bills.has(s.bill_id)&&outstanding(s)>0&&!s.reported&&!s.statement&&!s.email_sent_at)
    .map(s=>({s,b:bills.get(s.bill_id)})).sort(order)
}
// The statement references existing shares. It never creates another charge.
export function bundle(lines,tenants){
  const groups=new Map()
  for(const line of lines){
    const {s,b}=line
    const person=tenants.find(t=>t.id===s.tenant_id&&t.property_id===b.property_id)
    if(!person||b.property_id!==lines[0].b.property_id||b.id!==s.bill_id)return {error:'Check the tenant and property on each bill.',groups:[]}
    if(!groups.has(person.id))groups.set(person.id,{person,lines:[]})
    groups.get(person.id).lines.push(line)
  }
  const list=[...groups.values()]
  for(const g of list){
    const first=g.lines[0].b
    if(!g.person.email)g.problem='Add a test email on the tenant record first.'
    else if(list.some(other=>other!==g&&other.person.email?.trim().toLowerCase()===g.person.email.trim().toLowerCase()))g.problem='Two recipients share this email. Check their contact details before combining bills.'
    else if(!first.payee?.value||g.lines.some(x=>!x.b.payee?.value))g.problem='A charge has no PayID. Review it separately. Adding a new PayID only affects future charges.'
    else if(g.lines.some(x=>recipient(x.b)!==recipient(first)))g.problem='These bills have different PayIDs. Group them by recipient.'
    else if(g.lines.some(x=>x.b.address!==first.address))g.problem='The supply address changed. Review these bills separately.'
    else if(new Set(g.lines.map(x=>x.b.id)).size!==g.lines.length)g.problem='This bill appears twice. Check the tenant history.'
  }
  return {groups:list,error:list.some(g=>g.problem)?'Resolve the highlighted issues or deselect the affected bill.':''}
}
export function issue(groups){
  const updates=new Map()
  const sent=new Date().toISOString()
  for(const g of groups){
    if(g.problem||g.lines.some(({s})=>s.statement||s.email_sent_at||s.reported||!outstanding(s)))throw Error('Invalid statement')
    const statement='SU-'+crypto.randomUUID().slice(0,8).toUpperCase()
    for(const {s} of g.lines)updates.set(s.id,{statement,email_sent_at:sent})
  }
  return updates
}
export function linked(account,id){
  const item=account.billSplits.find(s=>s.id===id)
  const bill=account.bills.find(b=>b.id===item?.bill_id)
  if(!item||!bill)return []
  if(!item.statement)return [{s:item,b:bill}]
  const lines=account.billSplits.filter(s=>s.statement===item.statement&&s.tenant_id===item.tenant_id)
    .map(s=>({s,b:account.bills.find(b=>b.id===s.bill_id)}))
  if(lines.some(l=>!l.b||l.b.property_id!==bill.property_id||recipient(l.b)!==recipient(bill)||l.b.address!==bill.address))return []
  return lines.sort(order)
}
export function applyReceipt(lines,value){
  const amount=cents(value)
  if(!/^\d{1,11}(\.\d{1,2})?$/.test(value)||amount<1||amount>total(lines))return null
  let remaining=amount
  const updates=new Map()
  for(const {s} of [...lines].sort(order)){
    const due=outstanding(s)
    if(!due)continue
    const applied=Math.min(due,remaining)
    updates.set(s.id,{amount_paid:(cents(s.amount_paid)+applied)/100,reported:false,status:applied===due?'paid':s.status})
    remaining-=applied
  }
  return updates
}
export function practice(today=localDay(),samDays=15,electricity="90"){
  const place={name:'Harbour House',address:'8 Harbour Walk, Docklands VIC 3008',id:'example',code:'demo'}
  const payee={type:'email',name:'Example Rentals',value:'rent@example.invalid'}
  const tenants=['Alex Kim','Sam Lee'].map((name,i)=>({name,id:'u'+i,property_id:place.id,
    move_in_date:plusDays(today,i?1-samDays:-29),number_of_occupants:1,email:(i?'sam':'alex')+'@example.invalid'}))
  const account={properties:[place],tenants,bills:[],billSplits:[]}
  for(const [type,supplier,amount] of [['electricity','Alinta Energy',electricity],['gas','Sumo','60'],['internet','Aussie Broadband','60']]){
    const result=allocation({billType:type,supplier,amount,periodStart:plusDays(today,-29),periodEnd:today,
      property:place.code,dueDate:plusDays(today,10)},account,{demo:{utility_due_rule:'payment'}},today)
    const id='practice-'+type
    account.bills.push({...result.bill,supplier,id,payee,totalCents:result.cents,address:place.address,propertyName:place.name,example:true})
    account.billSplits.push(...result.shares.map(s=>({...s,id:id+s.tenant_id,bill_id:id,status:'pending',amount_paid:0})))
  }
  return account
}
