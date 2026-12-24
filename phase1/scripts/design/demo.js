import {useState} from 'react'
export function useDemo(saved){
  const [billSplits,setSplits]=useState(saved.billSplits)
  const [proofs,setProofs]=useState({})
  return {...saved,proofs,setProof:(id,v)=>setProofs(old=>({...old,[id]:v})),billSplits,
    changeShares:updates=>setSplits(rows=>rows.map(row=>updates.has(row.id)?{...row,...updates.get(row.id)}:row))}
}
