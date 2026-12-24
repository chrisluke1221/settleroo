import {valid,plusDays} from './local/cycles.mjs'

export const blankRule={utility_due_rule:'payment',utility_due_days:0}
export const sampleAddresses=[
  '12 Sample Lane, Carlton VIC 3053','16 Example Road, Richmond VIC 3121',
  'Unit 4, 28 Example Parade, Brunswick East VIC 3057','8 Harbour Walk, Docklands VIC 3008',
  'Unit 14, 28 Example Parade, Brunswick East VIC 3057'
]
export const clean=s=>String(s??'').trim().replace(/\s+/g,' ')
const normal=s=>clean(s).toLowerCase().replace(/[.,]/g,'')
export const slot=(p,today)=>p.move_in_date>today?'Upcoming':p.move_out_date&&p.move_out_date<today?'Former':'Current'
export const paymentOf=place=>place?.payees?.find(a=>a.id===place.defaultPayee)||null
export function propertyError(p,places,rule){
  if(!clean(p.address))return 'Enter the full supply address, including any unit number.'
  if(places.some(x=>x.id!==p.id&&normal(x.address)===normal(p.address)))return 'This address is already saved. Check the unit number or edit the existing property.'
  if(places.some(x=>x.id!==p.id&&normal(x.name)===normal(clean(p.name)||p.address)))return 'Use a different display name so the two homes are easy to tell apart.'
  if(rule.utility_due_rule!=='payment'&&(!Number.isInteger(+rule.utility_due_days)||+rule.utility_due_days<1||+rule.utility_due_days>365))return 'Use 1–365 whole days.'
  return ''
}
export function tenantError(t,people){
  if(!clean(t.name))return 'Enter the name of the person responsible for this share.'
  if(t.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t.email.trim()))return 'Check the email address or leave it blank.'
  if(!valid(t.move_in_date))return 'Choose a valid move-in date.'
  if(t.move_out_date&&(!valid(t.move_out_date)||t.move_out_date<t.move_in_date))return 'The last day must be on or after move-in.'
  if(!Number.isInteger(+t.number_of_occupants)||+t.number_of_occupants<1||+t.number_of_occupants>30)return 'Choose a whole number of occupants between 1 and 30.'
  const clash=people.find(o=>o.id!==t.id&&o.property_id===t.property_id&&
    (!o.move_out_date||o.move_out_date>=t.move_in_date)&&(!t.move_out_date||t.move_out_date>=o.move_in_date)&&
    ((normal(t.name)===normal(o.name)&&normal(t.room)===normal(o.room))||
    (t.email&&clean(o.email).toLowerCase()===clean(t.email).toLowerCase()&&normal(t.email)!=='demo@example.invalid')))
  return clash?'An occupant with the same email or name and room already overlaps these dates. Edit the existing record to avoid double counting.':''
}
export function payeeError(a,others){
  if(!clean(a.name))return 'Add the recipient name shown in the banking app.'
  if(a.type==='email'?!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.value):! /^(04\d{8}|\+614\d{8})$/.test(a.value))return a.type==='email'?'Enter an email PayID.':'Enter an Australian mobile beginning 04 or +614.'
  const key=x=>x.toLowerCase().replace(/^\+61/,'0')
  return others.some(o=>o.id!==a.id&&key(o.value)===key(a.value))?'That PayID is already saved for this property.':''
}
export function demoBill(property,today){
  const debit=plusDays(today,14)
  return {id:crypto.randomUUID(),property,received:today,provider:'Alinta Energy',source:'Household test · fictional statement',
    flags:[],fields:{billType:'electricity',periodStart:plusDays(today,-29),periodEnd:today,
      providerIssueDate:today,providerDueDate:debit,directDebitDate:debit},
    figures:['Current charges · $90.00','Total balance · $90.00'],suggestion:'90.00'}
}
export function validPortfolio(state){
  const places=state.properties
  if(state.version!==2||!Array.isArray(places)||!places.length||places.length>1000)return false
  const ids=new Set(),codes=new Set()
  const text=(x,n)=>typeof x==='string'&&x.length<=n&&!!x.trim()
  for(const p of places){
    if(!p||!text(p.id,64)||!text(p.code,80)||!text(p.address,220)||!text(p.name,220)||
      !/^[a-zA-Z0-9-]+$/.test(p.id)||!/^Settleroo-P[a-zA-Z0-9-]+$/.test(p.code)||
      ids.has(p.id)||codes.has(p.code)||!Object.hasOwn(state.rules,p.code))return false
    ids.add(p.id);codes.add(p.code)
    const rule=state.rules[p.code]
    if(!rule||!['payment','before_due','before_debit','after_issue'].includes(rule.utility_due_rule)||propertyError(p,[],rule))return false
    if(!Array.isArray(p.payees)||p.payees.some(a=>!a||!text(a.id,64)||!text(a.name,80)||
      !['email','mobile'].includes(a.type)||!text(a.value,120)||payeeError(a,[])))return false
    if(p.payees.length?!paymentOf(p):!!p.defaultPayee)return false
    if(new Set(p.payees.map(a=>a.id)).size!==p.payees.length)return false
  }
  return state.tenants.every(t=>ids.has(t.property_id)&&text(t.id,64)&&text(t.name,80)&&
    Number.isInteger(t.number_of_occupants)&&t.number_of_occupants>=1&&t.number_of_occupants<=30&&
    valid(t.move_in_date)&&(!t.move_out_date||valid(t.move_out_date)&&t.move_out_date>=t.move_in_date))&&
    new Set(state.tenants.map(t=>t.id)).size===state.tenants.length&&state.bills.every(b=>ids.has(b.property_id))
}
