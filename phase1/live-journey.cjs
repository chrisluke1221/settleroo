// Execute both published clients in separate documents. Only synthetic fixtures.
// No network, production identity, tenant message or payment operation is used.
const {JSDOM,VirtualConsole}=require('jsdom')
const {fireEvent}=require('@testing-library/dom')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const dir=process.argv[2]||'../build'
const read=name=>fs.readFileSync(dir+'/'+name,'utf8')
const origin='https://test.invalid'
const owner={id:'fake-owner',email:'owner@example.invalid',email_confirmed_at:'2026-12-01',user_metadata:{full_name:'Example Owner'},app_metadata:{operator:true}}
const property={id:'sample',name:'Example House',address:'1 Example Road'}
const bill={id:'sample-bill',property_id:property.id,status:'issued',bill_type:'gas',total_amount:42,billing_period_start:'2026-01-01',billing_period_end:'2026-01-31'}
const tenant={id:'sample-tenant',property_id:property.id,name:'Example Resident',room:'1',move_in_date:'2026-01-01',number_of_occupants:1,status:'active'}
const split={id:'sample-split',bill_id:bill.id,tenant_id:tenant.id,tenant_name:tenant.name,owed_amount:42,amount_paid:10,status:'pending'}
const ledger={properties:[property],tenants:[tenant],bills:[bill],bill_splits:[split],rent_rates:[],subscriptions:null,landlord_settings:null,bill_split_exceptions:[]}
const wait=ms=>new Promise(done=>setTimeout(done,ms))
const errors=[]
function open(path,storage={},fixtures=ledger){
  const home=path==='/'||path.startsWith('/#')
  const workspace=path==='/workspace/'
  const html=read(workspace?'workspace/index.html':home?'index.html':'existing.html')
  const console=new VirtualConsole()
  console.on('jsdomError',e=>{if(!/Not implemented: navigation/.test(e.message))errors.push(e.message)})
  const w=new JSDOM(html,{url:(workspace?'https://settleroo.netlify.app':origin)+path,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:console}).window
  const doc=w.document
  Object.assign(w,{TextEncoder,TextDecoder,Headers,Request,Response,AbortController,AbortSignal,structuredClone,scrollTo(){}})
  Object.defineProperty(w,'crypto',{value:globalThis.crypto})
  for(const [key,val] of Object.entries(storage))w.localStorage.setItem(key,val)
  const calls=[]
  w.fetch=async(input,opts={})=>{
    const route=new URL(input.url||input,origin).pathname
    calls.push(route)
    if(route==='/auth/v1/token')return Response.json({access_token:'test-only',refresh_token:'test-refresh',token_type:'bearer',expires_in:3600,user:owner})
    if(route==='/auth/v1/logout')return new Response(null,{status:204})
    if(route==='/rest/v1/rpc/report_bill_payment'){
      const args=JSON.parse(opts.body)
      assert.equal(args.p_remaining_cents,3200)
      if(path.endsWith('/timeout'))return Response.json({message:'Refresh this bill'},{status:400})
      fixtures.bill_splits[0].payment_reported_at='2027-01-01T03:00:00Z'
      return Response.json(fixtures.bill_splits[0].payment_reported_at)
    }
    if(route==='/rest/v1/rpc/get_tenant_payment_bill')return Response.json(/\/(sample|timeout)$/.test(path)?[{
      payment_reported_at:fixtures.bill_splits[0].payment_reported_at,
      ...bill,...split,property_name:property.name,status:'viewed',bill_tenant_count:1,percentage:100,
      occupancy_days:31,person_days:31,number_of_occupants:1,bill_total_person_days:31
    }]:[])
    const auth=new Headers(opts.headers||input.headers).get('authorization')
    if(auth!=='Bearer test-only')errors.push('Missing session on '+route)
    if(route==='/rest/v1/rpc/operator_get_metrics')return Response.json({split_violations:1,signups_30d:3,plan_mix:{free:1}})
    if(route==='/rest/v1/rpc/operator_list_accounts')return Response.json([{...owner,plan_id:'free'}])
    if(route==='/api/feedback')return Response.json({founder:true,enrolled:true})
    if(route==='/api/founder')return Response.json({entries:[],counts:[1,1],volunteers:[],total:0})
    if(route==='/api/workspace')return Response.json({invite:true})
    if(workspace){
      const table=route.split('/').pop()
      if(route==='/rest/v1/rpc/workspace_review_report'){
        const {p}=JSON.parse(opts.body)
        assert.equal(p.reported,'2027-01-01T03:00:00Z')
        assert.equal(p.cents,3200)
        assert.equal(p.paid,1000)
        assert.equal(p.confirmed,true)
        Object.assign(fixtures.bill_splits[0],{payment_reported_at:null,status:'paid',amount_paid:42})
        return Response.json(split.id)
      }
      if(route==='/rest/v1/rpc/workspace_close_settled'){
        const {p}=JSON.parse(opts.body)
        assert.deepEqual(p,{tenant:tenant.id,property:property.id,version:'2027-01-01T00:00:00Z',confirmed:true,settled:true})
        fixtures.tenants=[{...tenant,status:'former',closed_without_date_at:'2027-01-02T00:00:00Z',move_out_date:null}]
        return Response.json(tenant.id)
      }
      if(route==='/rest/v1/rpc/workspace_tenancy'){
        const {p}=JSON.parse(opts.body)
        assert.equal(p.action,'payment')
        assert.equal(p.cents,3200)
        assert.equal(p.confirmed,true)
        fixtures.bill_splits[0].status='paid'
        fixtures.bill_splits[0].amount_paid=42
        return Response.json(tenant.id)
      }
      assert.equal(opts.method,'GET')
      assert.equal(new URL(input).searchParams.get('landlord_id'),'eq.'+owner.id)
      const rows=fixtures[table].map(row=>({...row,landlord_id:owner.id,updated_at:'2027-01-01T00:00:00Z'}))
      return Response.json(rows,{headers:{'Content-Range':'*/'+rows.length}})
    }
    const table=route.split('/').pop()
    if(Object.hasOwn(fixtures,table)&&(opts.method||'GET')==='GET')return Response.json(fixtures[table])
    errors.push('Unexpected request '+route)
    return Response.json({error:'Unexpected request'},{status:400})
  }
  const js=workspace?'workspace/preview.js':home?'app.js':html.match(/src="\/(static\/js\/main\.[a-z0-9]+\.js)"/)[1]
  w.eval(read(js))
  async function find(selector,text=''){
    for(let n=0;n<130;n++){
      const el=[...doc.querySelectorAll(selector)].find(el=>el.textContent.includes(text))
      if(el)return el
      await wait(15)
    }
    throw Error('Missing '+selector+' '+text+' on '+path+' '+errors.join(', ')+' '+doc.body.textContent.slice(0,390))
  }
  return {w,doc,find,calls,close:()=>w.close()}
}
async function test(){
  const {destination}=await import('./scripts/design/destination.mjs')
  for(const target of ['https://outside.invalid','//outside.invalid','/login','/dashboard/../login','/bill/test','/operator#fragment']){
    assert.equal(destination('?redirect='+encodeURIComponent(target)),'/dashboard')
  }
  assert.equal(destination('?redirect=/pricing&plan=pro&period=month&unknown=123'),'/pricing?plan=pro&period=month')
  assert.equal(destination('?redirect=/dashboard'),'/dashboard')
  assert.equal(destination('?redirect=/workspace/'),'/workspace/')
  const login=open('/#/signin',{'settleroo-phase1-session':'obsolete'})
  await login.find('button','Continue with Google')
  ;(await login.find('button','Email me a sign-in link')).click()
  await login.find('button','Send sign-in link')
  ;(await login.find('button','Use my password')).click()
  fireEvent.change(await login.find('input[type=email]'),{target:{value:owner.email}})
  fireEvent.change(await login.find('input[type=password]'),{target:{value:'test-only'}})
  ;(await login.find('button','Sign in')).click()
  assert.equal((await login.find('a','Opening your dashboard')).pathname,'/workspace/')
  const storage={...login.w.localStorage}
  const key=Object.keys(storage).find(k=>/^sb-.+-auth-token$/.test(k))
  assert.ok(key && !storage['settleroo-phase1-session'])
  login.close()
  const legacyLogin=open('/login')
  assert.equal((await legacyLogin.find('a','Continue to Settleroo')).hash,'#/signin')
  legacyLogin.close()
  const guard=open('/operator')
  assert.equal((await guard.find('a','Continue to Settleroo')).hash,'#/signin?redirect=%2Foperator')
  assert.equal(guard.calls.length,0)
  guard.close()
  const home=open('/',storage)
  assert.equal((await home.find('a','Opening your dashboard')).pathname,'/workspace/')
  home.close()
  const dashboard=open('/dashboard',storage)
  await dashboard.find('h1','Your portfolio')
  await dashboard.find('article',property.name)
  await dashboard.find('.live-totals','$32.00')
  assert.equal(dashboard.doc.querySelector('.needs-review'),null)
  assert.equal((await dashboard.find('a','Bills & balances')).pathname,'/workspace/')
  const workspace=open('/workspace/',storage,{...ledger,bills:[{...bill,bill_type:'rent'}],bill_splits:[{...split}],
    workspace_imports:[],workspace_statements:[]})
  try{
    await workspace.find('h1','Property overview')
    await workspace.find('button','Supplier inbox')
    assert.equal((await workspace.find('a','Manage properties')).pathname,'/properties')
    assert.equal((await workspace.find('a','Try sample bills')).search,'?example=bills')
    assert.equal(workspace.calls.length,7)
    const click=async text=>(await workspace.find('button',text)).click()
    workspace.w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
    workspace.w.HTMLDialogElement.prototype.close=function(){this.open=false}
    await click('Example Resident')
    await click('Record payment')
    await click('Use today')
    await wait(30)
    await click('Review payment')
    await workspace.find('button','Confirm live update')
    assert.equal(workspace.calls.length,7)
    await click('Confirm live update')
    await workspace.find('.record','Paid')
    assert.equal(workspace.calls.filter(x=>x.includes('/rpc/')).length,1)
    assert.equal(workspace.calls.length,15)
    await click('Record move-out')
    await click('I don’t know')
    const confirm=await workspace.find('button','Close tenancy')
    assert.ok(confirm.disabled)
    ;(await workspace.find('dialog input[type=checkbox]')).click()
    await wait(25)
    assert.equal(workspace.calls.length,15)
    assert.equal(confirm.disabled,false)
    confirm.click()
    await workspace.find('.rent-plan','Move-out date unknown')
    assert.equal(workspace.calls.length,23)
    assert.equal(workspace.calls.filter(x=>x.includes('/rpc/')).length,2)
    await workspace.find('.record','Paid')
    console.log('PASS workspace shared login, scoped reads, payment, undated closure and history after refresh')
  }finally{workspace.close()}
  const incomplete=open('/dashboard',storage,{...ledger,bill_splits:[]})
  await incomplete.find('aside','No shares recorded')
  assert.equal((await incomplete.find('aside a','gas')).search,'?tab=utilities')
  incomplete.close()
  await dashboard.find('main',tenant.name)
  await dashboard.find('main','Gas'.toLowerCase()+' bill')
  ;(await dashboard.find('a','Manage all')).click()
  await dashboard.find('h3',property.name)
  ;(await dashboard.find('a',property.name)).click()
  await dashboard.find('h1',property.name)
  ;(await dashboard.find('button','Utilities')).click()
  await dashboard.find('button[aria-pressed=true]','Utilities')
  dashboard.close()
  const empty=open('/dashboard',storage,{...ledger,properties:[],tenants:[],bills:[],bill_splits:[]})
  await empty.find('h1','Set up your first property')
  ;(await empty.find('a','Add a property')).click()
  await empty.find('input#address')
  empty.close()
  const admin=open('/operator',storage)
  await admin.find('h1','Founder dashboard')
  await admin.find('b','Split violations · All time · 1')
  await admin.find('td',owner.email)
  assert.deepEqual(admin.calls.sort(),['/rest/v1/rpc/operator_get_metrics','/rest/v1/rpc/operator_list_accounts'])
  const feedback=open((await admin.find('a','Feedback inbox')).getAttribute('href'),storage)
  await feedback.find('h2','Feedback inbox')
  ;(await feedback.find('button','Interviews')).click()
  await feedback.find('h2','Interview volunteers')
  assert.equal((await feedback.find('a','Overview')).pathname,'/operator')
  feedback.close()
  admin.close()
  const regular=JSON.parse(storage[key])
  regular.user.app_metadata={}
  const normal=open('/operator',{[key]:JSON.stringify(regular)})
  await normal.find('h1','Your portfolio')
  assert.ok(!normal.calls.some(c=>c.includes('operator')) && !normal.doc.body.textContent.includes('Founder'))
  normal.close()
  const preview=open('/#/practice',storage)
  await preview.find('label','Invitation code')
  assert.ok(!preview.calls.some(c=>c.includes('/rest/')))
  preview.close()
  const tenantPage=open('/bill/test-no-data',storage)
  await tenantPage.find('main','invalid or has expired')
  assert.deepEqual(tenantPage.calls,['/rest/v1/rpc/get_tenant_payment_bill'])
  tenantPage.close()
  const simulation={...ledger,bill_splits:[{...split}],workspace_imports:[],workspace_statements:[]}
  const statement=open('/bill/sample',{},simulation)
  await statement.find('h1','gas Bill')
  await statement.find('main','$32.00')
  assert.ok(!statement.doc.querySelector('nav'))
  assert.deepEqual(statement.calls,['/rest/v1/rpc/get_tenant_payment_bill'])
  ;(await statement.find('button','Report a transfer')).click()
  ;(await statement.find('button','Cancel')).click()
  assert.equal(statement.calls.length,1)
  ;(await statement.find('button','Report a transfer')).click()
  ;(await statement.find('button','Yes, report transfer')).click()
  await statement.find('main','Awaiting confirmation')
  await statement.find('main','$32.00')
  ;(await statement.find('button','Check status')).click()
  await statement.find('main','Awaiting confirmation')
  assert.equal(simulation.bill_splits[0].amount_paid,10)
  statement.close()
  const check=open('/workspace/',storage,simulation)
  check.w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
  check.w.HTMLDialogElement.prototype.close=function(){this.open=false}
  for(const label of ['Review transfers',tenant.name,'Review transfer','Use today','Review payment']){
    ;(await check.find('button',label)).click()
    await wait(30)
  }
  const confirm=await check.find('button','Confirm receipt')
  assert.equal(check.calls.length,7)
  confirm.click()
  await check.find('main','No more reports')
  assert.equal(simulation.bill_splits[0].status,'paid')
  assert.equal(check.calls.filter(x=>x.endsWith('review_report')).length,1)
  check.close()
  const timed=open('/bill/timeout',{}, {...ledger,bill_splits:[{...split}]})
  ;(await timed.find('button','Report a transfer')).click()
  ;(await timed.find('button','Yes, report transfer')).click()
  await timed.find('main','couldn’t verify')
  assert.doesNotMatch(timed.doc.body.textContent,/Awaiting confirmation|Payment recorded/)
  timed.close()
  console.log('PASS tenant cancel, report, refresh, owner utility receipt and expired while open')
  const logout=open('/operator',storage)
  await logout.find('h1','Founder dashboard')
  ;(await logout.find('button','Sign out')).click()
  await wait(150)
  assert.equal(logout.w.localStorage.getItem(key),null)
  logout.close()
  assert.deepEqual(errors,[])
  console.log('PASS combined sign-in, session reuse, live portfolio, setup, operator permissions, research, practice isolation, tenant routes and sign-out')
}
test().then(()=>process.exit(0),e=>{console.error(e.stack?.slice(0,850));process.exit(1)})
