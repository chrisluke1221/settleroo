// Run after the separate, public-key-only builds. Preserve all existing app paths.
const fs=require('node:fs')
const path=require('node:path')
const legacy=process.argv[2]||'../build'
const out='dist/combined'
const read=f=>fs.readFileSync(f,'utf8')
if(!read('dist/client/app.js').includes('Open your existing dashboard'))throw Error('Build with SETTLEROO_COMBINED=yes first')
if(read(path.join(legacy,'_redirects')).trim().replace(/\s+/g,' ')!=='/* /index.html 200')throw Error('Review changed legacy routes first')
fs.rmSync(out,{recursive:true,force:true})
fs.cpSync(legacy,out,{recursive:true})
fs.renameSync(out+'/index.html',out+'/existing.html')
fs.cpSync('dist/client',out,{recursive:true})
fs.writeFileSync(out+'/_redirects','/classic /classic-entry.html 200\n/* /existing.html 200\n')
fs.writeFileSync(out+'/classic-entry.html',read(out+'/existing.html').replace('<head>','<head><script src="/classic-entry.js"></script>'))
fs.writeFileSync(out+'/classic-entry.js',"history.replaceState(null,'','/'+location.search+location.hash)")
fs.writeFileSync(out+'/_headers',read('public/_headers').replace('/*\n','/\n')+'\n/app.js\n  Cache-Control: no-store\n/ui.css\n  Cache-Control: no-store\n')
