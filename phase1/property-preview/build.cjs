const fs=require('node:fs'),path=require('node:path')
const out=path.resolve(__dirname,'../dist/property-review')
const base=process.env.REACT_APP_SUPABASE_URL,key=process.env.REACT_APP_SUPABASE_ANON_KEY
if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base)||!key||
   !(key.startsWith('sb_publishable_')||JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role==='anon'))throw Error('Public Supabase config required')
const inbox=process.env.PROPERTY_RELEASE==='yes'
const callbacks=process.env.PREVIEW_CALLBACKS==='yes'
const codes=process.env.PREVIEW_EMAIL_CODES==='yes'
fs.rmSync(out,{recursive:true,force:true})
fs.mkdirSync(out,{recursive:true})
require('esbuild').buildSync({entryPoints:[path.resolve(__dirname,'app.jsx')],outfile:out+'/preview.js',bundle:true,minify:true,
  define:{INTEGRATED:JSON.stringify(process.env.PROPERTY_INTEGRATED==='yes'),
    MAIL_READY:JSON.stringify(process.env.WORKSPACE_MAIL==='yes'),
    INBOUND:JSON.stringify(/^[a-z0-9.-]+$/.test(process.env.WORKSPACE_INBOUND||'')?process.env.WORKSPACE_INBOUND:''),
    WITH_INBOX:JSON.stringify(inbox),SUPABASE_ORIGIN:JSON.stringify(base),PUBLIC_KEY:JSON.stringify(key),CALLBACKS:JSON.stringify(callbacks),EMAIL_CODES:JSON.stringify(codes),'process.env.NODE_ENV':'"production"'}})
fs.copyFileSync(__dirname+'/preview.css',out+'/preview.css')
if(inbox)fs.cpSync(__dirname+'/../public/bill-reader',out+'/bill-reader',{recursive:true})
const fonts=__dirname+'/../node_modules/@fontsource-variable/dm-sans/'
fs.copyFileSync(fonts+'files/dm-sans-latin-wght-normal.woff2',out+'/dm.woff2')
fs.copyFileSync(fonts+'LICENSE',out+'/dm-license.txt')
fs.writeFileSync(out+'/index.html','<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Settleroo · Property preview</title><link rel="stylesheet" href="/preview.css"><script src="/preview.js" defer></script></head><body><div id="root"></div></body></html>')
fs.writeFileSync(out+'/_headers',[
 '/*','  Cache-Control: private, no-store','  X-Robots-Tag: noindex, nofollow, noarchive','  Referrer-Policy: no-referrer',
 '  X-Content-Type-Options: nosniff','  X-Frame-Options: DENY',
 "  Content-Security-Policy: default-src 'none'; script-src 'self'"+(inbox?" 'wasm-unsafe-eval'; worker-src 'self' blob:":'')+"; style-src 'self'; font-src 'self'; connect-src 'self' "+base+"; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",""
].join('\n'))
console.log('Property journey built',{callbacks,codes,inbox})
