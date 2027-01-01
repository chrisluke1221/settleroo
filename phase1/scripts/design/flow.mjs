import {valid} from './local/cycles.mjs'
import {resolveDeadline} from './local/utilityDeadline.js'
import {computeSplits,computeFlatSplitByHeadcount,usesFlatSplit} from '../../src/lib/billSplit.js'

export function allocation(form,account,rules,today,includeZero=false){
  const {property,billType,periodStart,periodEnd,amount}=form
  if(!Object.hasOwn(rules,property))return {error:'Choose the property from the original statement.'}
  if(!form.supplier.trim()||!billType)return {error:'Enter the supplier name and utility type.'}
  if(!valid(periodStart)||!valid(periodEnd)||periodStart>periodEnd)return {error:'Check the billing period. The end must be on or after the start.'}
  const deadline=resolveDeadline(rules[property],form,today)
  if(deadline.error||!valid(deadline.dueDate))return {error:deadline.error||'Choose a tenant deadline or supply a valid provider date.'}
  const value=amount.trim()
  if(!/^\d{1,8}(\.\d{1,2})?$/.test(value)||Number(value)<=0)return {error:'Enter verified current charges greater than zero, with up to two decimal places.'}
  const place=account.properties.find(p=>p.code===property)
  if(!place)return {error:'This property is unavailable.'}
  const collision=account.bills.some(b=>b.property_id===place.id&&(b.bill_type===billType||b.bill_types?.includes(billType))&&
    b.billing_period_start<=periodEnd&&b.billing_period_end>=periodStart)
  if(collision)return {error:'This period overlaps a bill for this property and utility. Check Completed before continuing.'}
  const roster=account.tenants.filter(t=>t.property_id===place.id)
  const split=usesFlatSplit(billType)?computeFlatSplitByHeadcount:computeSplits
  const shares=split(roster,periodStart,periodEnd,Number(value)).filter(s=>includeZero||s.owed_amount>0)
  if(!shares.length)return {error:'No occupants overlap these dates. Check the property and billing period.'}
  const cents=Math.round(Number(value)*100)
  if(shares.reduce((sum,s)=>sum+Math.round(s.owed_amount*100),0)!==cents)return {error:'Shares do not reconcile. Return to the inbox.'}
  return {shares,cents,place,deadline:deadline.dueDate,bill:{
    property_id:place.id,bill_type:billType,billing_period_start:periodStart,billing_period_end:periodEnd,due_date:deadline.dueDate,
  }}
}
