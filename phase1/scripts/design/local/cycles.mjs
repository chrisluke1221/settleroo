// All cycle dates are calendar days on the pilot Mac. Use UTC only for date arithmetic.
const pad = n => String(n).padStart(2,'0')
export const localDay = (d=new Date())=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
const iso = d => d.toISOString().slice(0,10)
export function valid(day){
  const d=new Date(day+'T00:00Z')
  return /^20\d\d-\d\d-\d\d$/.test(day) && Number.isFinite(+d) && iso(d)===day
}
export const daysBetween=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000
export const plusDays=(day,n)=>iso(new Date(Date.parse(day)+n*86400000))
export function expected(plan,step=0){
  const [year,month,day]=plan.start.split('-').map(Number)
  const offset=month-1+(plan.count+step)*plan.months
  const last=new Date(Date.UTC(year,offset+1,0)).getUTCDate()
  return iso(new Date(Date.UTC(year,offset,Math.min(day,last))))
}
export const utilities=['electricity','gas','water','internet','other']
export const frequencies={1:'Monthly',2:'Every 2 months',3:'Quarterly',6:'Every 6 months',12:'Yearly'}
const normal=name=>name.trim().toLowerCase().replace(/\s+/g,' ').replace(/^alinta energy$/,'alinta')
export function validate(p,properties,plans){
  if (!properties.includes(p.property)||!utilities.includes(p.type))return 'Choose a property and utility.'
  if (typeof p.supplier!=='string'||!p.supplier.trim()||p.supplier.length>55)return 'Enter a supplier name up to 55 characters.'
  if(!valid(p.start)||!Number.isInteger(p.count)||p.count<0||p.count>1200||!Number.isInteger(p.months)||!Object.hasOwn(frequencies,p.months))return 'Check the frequency and expected date.'
  if(plans.some(s=>s.id!==p.id&&s.property===p.property&&s.type===p.type&&normal(s.supplier)===normal(p.supplier)))return 'This supplier and utility are already tracked at this property. Edit the existing schedule.'
  return ''
}
export function assess(p,rows,today){
  const day=expected(p), gap=daysBetween(today,day)
  // A potential match cannot clear a reminder. Even a single match needs human review.
  const possible=rows.filter(r=>p.property===r.property && r.fields.billType===p.type &&
    r.provider && normal(r.provider)===normal(p.supplier) &&
    r.received>=plusDays(day,-7) && r.received<plusDays(expected(p,1),-7) &&
    (!p.last||r.received>p.last))
  if(p.paused)return {day,state:'paused',label:'Paused',possible:[]}
  if(possible.length)return {day,state:'review',label:possible.length===1?'Check match':'Check matches',possible}
  if(gap<0)return {day,state:'late',label:(-gap)+' day'+(gap===-1?'':'s')+' late',possible}
  if(gap<=7)return {day,state:'soon',label:gap===0?'Today':gap===1?'Tomorrow':'In '+gap+' days',possible}
  return {day,state:'later',label:'Scheduled',possible}
}
export function advance(p,received,today){
  if(p.paused||!valid(received)||received>today||received<plusDays(expected(p),-7)||(p.last&&received<=p.last))
    throw Error('Check the arrival date. It must follow the last receipt, be at most 7 days early and no later than today.')
  if(!valid(expected(p,1)))throw Error('The next date is beyond the supported range.')
  return {...p,count:p.count+1,last:received}
}
export function examples([a,b],day){
  return [
    [a,'Alinta Energy','electricity',1,-4],
    [b,'Alinta Energy','electricity',1,-4],
    [a,'Sumo','gas',3,-3],
    [b,'Yarra Valley Water','water',3,-5],
    [a,'Aussie Broadband','internet',1,3],
    [b,'Sumo','gas',3,16]
  ].map(([property,supplier,type,months,n],i)=>({id:'example-'+i,property,supplier,type,months,start:plusDays(day,n),count:0}))
}
