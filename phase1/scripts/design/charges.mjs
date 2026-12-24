// Editable defaults are independent of sender verification and never grant approval.
const chargeLabel=/^(?:Current charges|New charges|Total current charges|Charges this period)$/i
const reviewOnly=new Set([
  'Check the current charges manually against the original statement.',
  'Sender could not be verified as Alinta. Compare the original before proceeding.',
  'Check the original email. Its figures could not be verified.',
  'Check current charges against the original.'
])

export function pdfCharge(hits,standalone=false){
  const current=hits.find(h=>chargeLabel.test(standalone?h.label:h.label.replace(/^PDF · /,''))&&
    (standalone||h.label.startsWith('PDF · ')))
  const cents=current?.cents
  if(!Number.isSafeInteger(cents)||cents<=0)return ''
  // A conflicting email amount or a different balance needs manual resolution.
  if(hits.some(h=>h.cents!==cents||/adjustment|previous balance|balance before/i.test(h.label)))return ''
  return (cents/100).toFixed(2)
}

// Pre-upgrade drafts keep only the labelled display figures. Fail closed if a
// figure cannot be recognised. No re-download or mutation of the old draft.
function legacyCharge(row){
  const hits=[]
  for(const figure of row.figures||[]){
    const match=figure.match(/^((?:PDF · |Email · )?[A-Za-z ]+?)(?: · | )\$(\d+)\.(\d\d)$/)
    if(!match)return ''
    hits.push({label:match[1],cents:Number(match[2]+match[3])})
  }
  return pdfCharge(hits,row.source?.startsWith('PDF · '))
}
export function statementAmount(row){
  if((row.flags||[]).some(flag=>!reviewOnly.has(flag)))return ''
  if(row.suggestion)return row.suggestion
  if(!row.fields?.billType||!row.provider||!row.fields.periodStart||!row.fields.periodEnd)return ''
  return row.pdfCharge??legacyCharge(row)
}
export function draftAmount(row){
  return row.edits?.amount??statementAmount(row)
}
