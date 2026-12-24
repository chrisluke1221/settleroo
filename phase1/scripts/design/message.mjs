import PostalMime from 'postal-mime'
import {billEvidence} from './local/billEvidence.js'
import {readUtilityFile} from './readUtilityFile.js'

// Treat message markup as untrusted text. Never display its HTML or request remote images.
export async function readMessage(file,signal,progress,extract=readUtilityFile){
  if(file.size>10485760)throw Error('size')
  const mail=await PostalMime.parse(await file.arrayBuffer(),{maxPartCount:80,maxNestingDepth:10,maxHeadersSize:200000,forceRfc822Attachments:true})
  let body,pdf
  try{body=readBody(mail)}catch{}
  const docs=mail.attachments.filter(a=>a.mimeType==='application/pdf'||/\.pdf$/i.test(a.filename||''))
  if(docs.length===1){
    try{pdf=await extract(new Blob([docs[0].content]),signal,progress)}catch{}
  }
  return reconcile(body,pdf,mail.subject)
}
export function readBody(mail){
  const reader=billEvidence()
  const html=String(mail.html||'').slice(0,500000)
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
    .replace(/<\/?(div|br|p|td|tr|th|li)\b[^>]*>/gi,'\n')
    .replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ')
  const summary=[mail.text,html].filter(Boolean).join('\n')
  for(const [i,line] of summary.slice(0,200000).split(/[\r\n]+/).entries()){
    if(line.trim()&&line.length<=4096)reader.accept(line,0,0,-12*i)
  }
  return reader.finish()
}
export function reconcile(body,pdf,subject){
  if(!body&&!pdf)throw Error('manual')
  const warnings=[...new Set([...(body?.warnings||[]),...(pdf?.warnings||[])])]
  if(!pdf)warnings.push('One readable PDF is needed to compare the email and statement.')
  if(!body)warnings.push('Check the original email. Its figures could not be verified.')
  if(/receipt|reminder|payment received/i.test(subject||''))warnings.push('This could be a payment receipt or reminder.')
  function compare(a,b){
    if(a&&b&&a!==b){warnings.push('Conflicting email and PDF details were left blank.');return ''}
    return a||b||''
  }
  const fields={}
  for(const k of ['billType','periodStart','periodEnd','directDebitDate','providerDueDate','providerIssueDate'])
    fields[k]=compare(pdf?.fields[k],body?.fields[k])
  const provider=compare(pdf?.provider,body?.provider)
  const matches=pdf?.candidate&&body?.hits.some(h=>(h.cents/100).toFixed(2)===pdf.candidate&&/^(total balance|amount due|total amount payable|direct debit amount|current charges|total due)$/i.test(h.label))
  if(!matches)warnings.push('Check the current charges manually against the original statement.')
  const hits=[...(body?.hits||[]).map(h=>({...h,label:'Email · '+h.label})),...(pdf?.hits||[]).map(h=>({...h,label:'PDF · '+h.label}))]
  return {provider,fields,hits,warnings:[...new Set(warnings)],candidate:matches&&!warnings.length?pdf.candidate:''}
}
