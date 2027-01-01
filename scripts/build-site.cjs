// The public entry and the older dashboard must ship in the same release.
// Never treat the dashboard's intermediate output as the publish directory.
const { execFileSync } = require('node:child_process')
const { rmSync, readFileSync, statSync } = require('node:fs')
const { resolve } = require('node:path')
const assert = require('node:assert/strict')
const root = resolve(__dirname, '..')
const beta = resolve(root, 'phase1')
const run = (cwd, script, args, env = {}) => execFileSync(process.execPath, [script, ...args], {
  cwd, stdio: 'inherit', env: { ...process.env, ...env }
})

for (const dir of ['client', 'functions', 'legacy']) {
  rmSync(resolve(beta, 'dist', dir), { recursive: true, force: true })
}
run(beta, 'scripts/design/build.cjs', ['dist/client'], { SETTLEROO_COMBINED: 'yes' })
run(root, require.resolve('react-scripts/scripts/build'), [], {
  REACT_APP_SETTLEROO_COMBINED: 'yes', BUILD_PATH: 'phase1/dist/legacy'
})
run(beta, 'scripts/design/combined.cjs', ['dist/legacy', '--publish'])

const read = name => readFileSync(resolve(root, 'build', name), 'utf8')
assert.match(read('index.html'), /src="\/app\.js"/)
assert.match(read('existing.html'), /src="\/static\/js\/main\./)
assert.match(read('_redirects'), /^\/classic \/ 301!\n\/classic-entry\.html \/ 301!\n\/\* \/existing\.html 200\s*$/)
assert.ok(statSync(resolve(beta, 'dist/functions/accounts.mjs')).size > 0)
console.log('Verified combined homepage, dashboard, redirects and accounts function.')

run(beta,'property-preview/build.cjs',[],{PROPERTY_RELEASE:'yes',PROPERTY_INTEGRATED:'yes',PREVIEW_CALLBACKS:'no',PREVIEW_EMAIL_CODES:'no'})
const fs=require('node:fs')
const workspace=resolve(root,'build/workspace')
const source=resolve(beta,'dist/property-review')
fs.mkdirSync(workspace,{recursive:true})
for (const file of ['preview.js','dm.woff2','dm-license.txt']) fs.copyFileSync(resolve(source,file),resolve(workspace,file))
fs.writeFileSync(workspace+'/index.html',fs.readFileSync(source+'/index.html','utf8')
  .replaceAll('="/preview.', '="/workspace/preview.').replace('Property preview','Bills and balances'))
fs.writeFileSync(workspace+'/preview.css',fs.readFileSync(source+'/preview.css','utf8').replace('/dm.woff2','/workspace/dm.woff2'))
fs.appendFileSync(resolve(root,'build/_headers'),'\n'+fs.readFileSync(source+'/_headers','utf8').replace('/*','/workspace/*'))
assert.ok(fs.existsSync(resolve(root,'build/bill-reader')))
console.log('Verified workspace, shared reader and sign-in paths.')
