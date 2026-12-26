// All totals use the existing deterministic splitter. The server runs these checks again on issue.
import {valid,daysBetween,plusDays,expected,utilities} from './local/cycles.mjs'
import {allocation} from './flow.mjs'
import {blankRule,clean,propertyError,tenantError} from './household.mjs'
import {cents,title} from './statements.mjs'

// Informational only. No subscription or payment is created during the beta.
export const freeHomes=2
export const monthlyCents=count=>count>freeHomes?990:0
export const money=c=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(c/100)
export const id=()=>crypto.randomUUID()
export const day=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Australia/Melbourne'}).format(new Date())
export function requireThat(ok,message){if(!ok)throw new RangeError(message||'Check your entries.')}
function text(value,length=80,optional=false){
  requireThat(typeof value==='string' && clean(value).length<=length && (optional||clean(value)), 'Complete the required fields and check their length.')
  return clean(value)
}
export function homeDetails(x,other,setup=false){
  const address=text(x.address,180),name=text(x.name,100,true)||address
  const home={id:x.id,code:x.id,address,name,mode:x.mode,lead:x.lead,payee:text(x.payee),payid:text(x.payid),people:[]}
  requireThat(['share','expense'].includes(home.mode),'Choose how you manage the bills.')
  requireThat(Number.isInteger(home.lead)&&home.lead>=0&&home.lead<=30,'Use 0–30 days before payment.')
  requireThat(/^[a-z0-9._+-]+@example\.invalid$/i.test(home.payid),'Use a fictional PayID ending in @example.invalid.')
  home.expected=['electricity','gas','internet','water'].filter(t=>Array.isArray(x.expected)&&x.expected.includes(t))
  const err=propertyError(home,other,blankRule)
  requireThat(!err,err)
  requireThat(Array.isArray(x.people)&&x.people.length<=30&&(setup||home.mode==='expense'||x.people.length),'Add at least one resident.')
  for(const p of x.people){
    const person={id:text(p.id,36),property_id:x.id,name:text(p.name),room:text(p.room,45,true),
      number_of_occupants:p.number_of_occupants,move_in_date:p.move_in_date,move_out_date:p.move_out_date||''}
    requireThat(typeof person.move_in_date==='string'&&typeof person.move_out_date==='string'&&Number.isInteger(person.number_of_occupants),'Check the occupancy fields.')
    requireThat(/^[a-f0-9-]{36}$/.test(person.id)&&!home.people.some(t=>t.id===p.id),'Duplicate resident.')
    const error=tenantError(person,home.people)
    requireThat(!error,error)
    home.people.push(person)
  }
  return home
}
export const activeBills=(home)=>home.bills.filter(b=>!b.batch)
export const remaining=s=>s.total-s.paid
export const balance=h=>h.statements.reduce((sum,s)=>sum+remaining(s),0)
export function upcoming(home){
  const last=new Map()
  for(const b of home.bills){
    if(!last.has(b.billType)||last.get(b.billType).periodEnd<b.periodEnd)last.set(b.billType,b)
  }
  return [...last.values()].filter(b=>b.months).map(b=>({...b,next:expected({start:b.periodEnd,count:1,months:b.months})})).sort((a,b)=>a.next.localeCompare(b.next))
}
export function validateBill(b,home){
  const bill={id:b.id,billType:b.billType,supplier:text(b.supplier),amount:text(b.amount,11),months:b.months}
  requireThat(utilities.includes(bill.billType)&&[0,1,2,3,6,12].includes(bill.months),'Select a utility and frequency.')
  for(const k of ['periodStart','periodEnd','directDebitDate','providerDueDate','providerIssueDate']){
    const value=b[k]||''
    requireThat(typeof value==='string'&&(!value||valid(value)),'Check the dates.')
    bill[k]=value
  }
  requireThat(bill.periodStart&&bill.periodEnd&&bill.periodStart<=bill.periodEnd&&daysBetween(bill.periodStart,bill.periodEnd)<=730,'Check the period dates. Use a maximum of two years.')
  requireThat(/^\d{1,7}(\.\d{1,2})?$/.test(bill.amount)&&Number(bill.amount)>0,'Use a positive current charge with up to two decimals. Keep credits for separate review.')
  if(b.digest){
    requireThat(typeof b.digest==='string'&&/^[\d-]{63,127}$/.test(b.digest),'Invalid file reference.')
    bill.digest=b.digest
  }
  if(b.sample){
    const source=examples.find(x=>x.billType===bill.billType)
    requireThat(source&&source.supplier===bill.supplier&&source.amount===cents(bill.amount),'Check the sample current charge and supplier.')
    bill.sample=true
  }
  for(const other of home.bills){
    if(other.id===bill.id)continue
    requireThat(!bill.digest||bill.digest!==other.digest,'This file is already on this property.')
    requireThat(other.billType!==bill.billType||other.periodEnd<bill.periodStart||other.periodStart>bill.periodEnd,'This period overlaps an existing '+bill.billType+' bill. Check the dates or edit the existing draft.')
  }
  return bill
}
export const examples=[{supplier:'Alinta Energy',billType:'electricity',amount:9000},{supplier:'Sumo',billType:'gas',amount:6000},{supplier:'Aussie Broadband',billType:'internet',amount:6000}]
export function suggested(home,today=day()){
  const dates=activeBills(home).map(b=>b.directDebitDate||b.providerDueDate).filter(Boolean).sort()
  return dates.length?plusDays(dates[0],-home.lead):''
}
export function preview(home,due,today=day()){
  requireThat(home.mode==='share','Expense review does not create resident statements.')
  const bills=activeBills(home)
  requireThat(bills.length,'Add at least one bill before reviewing.')
  requireThat(typeof due==='string'&&valid(due)&&due>=today,'Choose a deadline today or later.')
  const groups=new Map()
  for(const b of bills){
    const result=allocation({...b,dueDate:due,property:home.id},{properties:[home],bills:[],tenants:home.people},{[home.id]:blankRule},today)
    requireThat(!result.error,title(b.billType)+' · '+result.error)
    const count=home.people.filter(p=>p.move_in_date<=b.periodEnd&&(!p.move_out_date||p.move_out_date>=b.periodStart)).length
    requireThat(count===result.shares.length,'The charge is too small to allocate one cent per resident.')
    const weight=result.shares.reduce((a,s)=>a+s.person_days,0)
    for(const s of result.shares){
      const group=groups.get(s.tenant_id)||{personId:s.tenant_id,name:s.tenant_name,room:s.room,address:home.address,property:home.name,due,payee:home.payee,payid:home.payid,lines:[],total:0,paid:0,reported:false}
      const amount=cents(s.owed_amount)
      group.lines.push({billType:b.billType,supplier:b.supplier,start:b.periodStart,end:b.periodEnd,charge:result.cents,amount,weight,units:s.person_days,days:s.occupancy_days,people:s.number_of_occupants,sample:!!b.sample})
      group.total+=amount
      groups.set(s.tenant_id,group)
    }
  }
  const statements=[...groups.values()]
  requireThat(statements.reduce((a,s)=>a+s.total,0)===bills.reduce((a,b)=>a+cents(b.amount),0),'Amounts do not reconcile.')
  return statements
}
