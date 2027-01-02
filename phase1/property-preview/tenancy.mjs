import {computeRentForPeriod} from '../../src/lib/rentCalc.js'
import {cents} from './model.mjs'

export const currency=n=>new Intl.NumberFormat('en-AU',{style:'currency',currency:'AUD'}).format(n/100)
export const showDate=value=>new Date(value+'T00:00Z').toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
const valid=value=>/^\d{4}-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().startsWith(value)
export const plus=(day,n)=>new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10)
const earlier=(a,b)=>a<b?a:b
export function dollars(value){
  if(!/^\d{1,7}(?:\.\d{1,2})?$/.test(value)||cents(value)<=0)throw Error('Enter an amount above zero with up to two decimal places.')
  return cents(value)
}
export const currentRate=(t,day)=>t.rates.find(r=>r.effective_from<=day&&(!r.effective_to||day<=r.effective_to))
export function firstOpenDate(t,today){
  const last=t.rows.filter(r=>r.bill.bill_type==='rent').map(r=>r.bill.billing_period_end).sort().at(-1)
  return [today,t.move_in_date,last?plus(last,1):''].sort().at(-1)
}
export function changeRate(t,today,form){
  const {frequency,from,amount}=form
  if(!['weekly','fortnightly','monthly'].includes(frequency))throw Error('Select a rent frequency.')
  if(!valid(from)||from<firstOpenDate(t,today))throw Error('Choose an unbilled date on or after the earliest date shown.')
  if((t.tenancyStatus||t.status)==='former'||(t.move_out_date&&from>t.move_out_date))throw Error('The new schedule would start after this tenancy ended.')
  if(t.rates.some(r=>r.effective_from>=from))throw Error('A rate already starts on or after this date. Check the history first.')
  const amount_cents=dollars(amount)
  const current=currentRate(t,from)
  if(current?.frequency===frequency&&current.amount_cents===amount_cents)throw Error('Change the frequency or weekly amount first.')
  const rates=t.rates.map(r=>r===current?{...r,effective_to:plus(from,-1)}:r)
  rates.push({tenant_id:t.id,frequency,amount_cents,effective_from:from,effective_to:t.move_out_date||null})
  return rates
}
// Calendar-month periods can start with a short first month. Shared deterministic engine prices each period.
export function periods(rates,start,end){
  const results=[]
  let cursor=start
  for(let i=0;i<3&&(!end||cursor<=end);i++){
    const r=rates.find(x=>x.effective_from<=cursor&&(!x.effective_to||x.effective_to>=cursor))
    if(!r)break
    const [year,month]=cursor.split('-').map(Number)
    const limit=r.frequency==='monthly'?new Date(Date.UTC(year,month,0)).toISOString().slice(0,10):plus(cursor,r.frequency==='weekly'?6:13)
    const stop=earlier(earlier(limit,end||limit),r.effective_to||limit)
    results.push({start:cursor,end:stop,...computeRentForPeriod(rates,cursor,stop)})
    cursor=plus(stop,1)
  }
  return results
}
export function departure(t,day,today){
  if(!valid(day)||day<t.move_in_date||day>today)throw Error('Use the last occupied day, between move-in and today.')
  if(t.rates.some(r=>r.effective_from>day))throw Error('A rate starts after this date. Review the rent history first.')
  return {rates:t.rates.map(r=>!r.effective_to||r.effective_to>day?{...r,effective_to:day}:r),
    affected:t.rows.filter(r=>r.bill.billing_period_end>day)}
}
export function receipt(row,amount,date,today){
  if((row.bill.bill_type!=='rent'&&!row.split.payment_reported_at)||!row.remaining||row.forward||row.bill.warning||row.bill.needs_reissue)
    throw Error('Check the original charge first.')
  const paid=dollars(amount)
  if(paid>row.remaining)throw Error('This is more than the remaining rent for this period.')
  if(!valid(date)||date>today)throw Error('Use the actual payment date, no later than today.')
  return {amount_paid:(row.owed-row.remaining+paid)/100,...(paid===row.remaining?{status:'paid',paid_at:date+'T01:00:00Z'}:{})}
}

// A settled closure never asserts an occupancy end date or creates receipts.
export function closureBlock(t,today){
  if(t.tenancyStatus!=='active'||t.move_out_date||!valid(t.move_in_date)||t.move_in_date>today)
    return 'Check the existing tenancy dates first.'
  if(t.outstanding!==0)return 'Settle the '+currency(t.outstanding)+' balance before closing without a date.'
  if(t.hasDraft||t.rows.some(r=>r.bill.warning||r.bill.needs_reissue)||
    t.property.warnings.some(b=>b.tenant_id===t.id))
    return 'Review this tenant’s draft or flagged bills before closing without a date.'
  return ''
}
