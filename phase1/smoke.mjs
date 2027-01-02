// GET public resources only. Run after deployment with a verified Netlify origin.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const base=process.argv[2]
assert.match(base,/^https:\/\/(?:[a-z0-9-]+--)?settleroo\.netlify\.app$/)
const dir=process.argv[3]||'../build'
const file=path=>readFileSync(dir+'/'+path)
const legacy=file('existing.html').toString()
const main=legacy.match(/src="(\/static\/js\/main\.[a-z0-9]+\.js)"/)[1]
const health=await fetch(base+'/api/health',{redirect:'error'})
assert.equal(health.status,200)
const fp=(await health.json()).fingerprint
assert.match(fp,/^[a-f0-9]{64}$/)
const paths=['','/','/workspace/','/workspace/preview.js','/workspace/preview.css','/workspace/dm.woff2','/bill-reader/pdf.js','/classic','/classic-entry.html','/app.js','/ui.css','/neighbourhood.svg','/dm-sans.woff2','/fraunces.woff2','/match.pdf',main,'/tabs.css','/operator','/dashboard','/properties','/bill/test-no-data','/privacy','/terms','/pricing','/login','/api/workspace','/api/resident','/api/founder','/api/feedback']
await Promise.all(paths.map(async p=>{
 const r=await fetch(base+p,{cache:'no-store'})
 if(p.startsWith('/api/'))return assert.equal(r.status,401,p)
 assert.equal(r.status,200,p)
 if(p==='/workspace/'){
   assert.match(r.headers.get('cache-control')||'',/no-store/)
   assert.equal((await r.text()).replace(/\n<!-- This site is hosted on Netlify\.[\s\S]*?-->/,''),file('workspace/index.html').toString())
   return
 }
 const landing=['','/','/classic','/classic-entry.html'].includes(p)
 if(landing)assert.equal(r.url,base+'/',p)
 const data=Buffer.from(await r.arrayBuffer())
 if(!landing&&p.includes('.'))return assert.ok(data.equals(file(p.slice(1))),p)
 const html=data.toString().replace(/\n<!-- This site is hosted on Netlify\.[\s\S]*?-->/,'')
 assert.equal(html,landing?file('index.html').toString():legacy,p)
}))
console.log('PASS',paths.length,'routes and assets, including both root spellings. Deployment fingerprint',fp)
