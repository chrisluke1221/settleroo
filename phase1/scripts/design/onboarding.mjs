import {billEvidence} from './local/billEvidence.js'
import {plusDays} from './local/cycles.mjs'
const au=s=>s.split('-').reverse().join('/')
export function exampleEvidence(today){
  const read=billEvidence()
  const lines=['Alinta Energy electricity bill','Bill period: '+au(plusDays(today,-29))+' to '+au(today),
    'Previous balance $30.00','Current charges $90.00','Total balance $120.00','Due date: '+au(plusDays(today,10))]
  lines.forEach((s,i)=>read.accept(s,1,0,600-i*24))
  return read.finish()
}
export function currentCharge(result){
  const amounts=result.hits.filter(h=>/^current charges$/i.test(h.label))
  return amounts.length===1?amounts[0].cents:null
}
