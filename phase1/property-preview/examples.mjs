export function sample() {
  const properties=[{id:'bay',name:'Bay House',address:'7 Example Street, Carlton'},
    {id:'elm',name:'Elm Terrace',address:'12 Sample Lane, Richmond'}]
  const tenants=['Alex','Sam','Kit','Jo','Lee'].map((name,i)=>({id:name,name,property_id:i<2?'bay':'elm',
    room:'Room '+(i<2?i+1:i-1),status:i===3?'former':'active',move_in_date:i===1?'2026-11-16':i===4?'2026-12-28':'2026-01-01',
    move_out_date:i===3?'2026-11-30':null}))
  const bills=[],bill_splits=[]
  function add(type,start,end,due,parts) {
    const id='demo'+bills.length
    bills.push({id,property_id:tenants.find(t=>t.id===parts[0][0]).property_id,bill_type:type,status:'issued',
      total_amount:parts.reduce((s,p)=>s+p[1],0),billing_period_start:start,billing_period_end:end,due_date:due})
    for(const [tenant_id,owed_amount,amount_paid=0,paid_at=null] of parts)bill_splits.push({id:id+tenant_id,bill_id:id,
      tenant_id,owed_amount,amount_paid,status:paid_at?'paid':'pending',paid_at,created_at:start+'T04:00:00Z'})
  }
  for(const [type,a,b] of [['electricity',60,30],['gas',40,20],['internet',30,30]]){
    add(type,'2026-11-01','2026-11-30','2026-12-05', [['Alex',a,type==='electricity'?40:0],['Sam',b,b,'2026-12-04T02:00Z']])
  }
  for(const m of ['08','09','10']){
    add('rent','2026-'+m+'-01','2026-'+m+'-07','2026-'+m+'-07',[['Alex',300,300,'2026-'+m+(m==='09'?'-07':'-09')+'T02:00Z']])
  }
  add('rent','2026-12-21','2026-12-27','2026-12-30',[['Alex',300],['Sam',300,300,'2026-12-26T02:00Z']])
  add('rent','2026-12-21','2026-12-27','2026-12-31',[['Kit',260]])
  add('water','2026-11-01','2026-11-30',null,[['Jo',20]])
  return {properties,tenants,bills,bill_splits}
}
