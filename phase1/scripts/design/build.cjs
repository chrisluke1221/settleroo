// Run from the project root with esbuild installed as a local development tool.
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');
const postcss = require('postcss');
const tailwind = require('tailwindcss');
const output = process.argv[2] || 'preview';
async function build() {
  fs.mkdirSync(output, {recursive:true});
  fs.cpSync('public',output,{recursive:true});
  for(const [family,style] of [['dm-sans','normal'],['fraunces','italic']]){
    const src='node_modules/@fontsource-variable/'+family;
    fs.copyFileSync(src+'/files/'+family+'-latin-wght-'+style+'.woff2',path.join(output,family+'.woff2'));
    fs.copyFileSync(src+'/LICENSE',path.join(output,family+'-license.txt'));
  }
  const url=process.env.REACT_APP_SUPABASE_URL, key=process.env.REACT_APP_SUPABASE_ANON_KEY;
  if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url)||!key||
     !(key.startsWith('sb_publishable_')||JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role==='anon'))
    throw Error('Set the public URL and publishable or anon key only.');
  const combined=process.env.SETTLEROO_COMBINED==='yes';
  const define={'process.env.SETTLEROO_COMBINED':JSON.stringify(combined?'yes':'no'),'process.env.REACT_APP_SUPABASE_URL':JSON.stringify(url),'process.env.REACT_APP_SUPABASE_ANON_KEY':JSON.stringify(key)};

  const styles = await postcss([tailwind({ ...require('../../tailwind.config.js'),content:['./src/**/*.{js,jsx}','./scripts/design/*.jsx'] })])
    .process(fs.readFileSync('src/index.css','utf8')+'\n'+fs.readFileSync('scripts/design/workspace.css','utf8')+'\n'+fs.readFileSync('scripts/design/beta.css','utf8')+'\n'+fs.readFileSync('scripts/design/landing.css','utf8')+'\n'+fs.readFileSync('scripts/design/tabs.css','utf8'),{from:'src/index.css'});
  fs.writeFileSync(path.join(output,'ui.css'),styles.css);
  await esbuild.build({
    entryPoints:['scripts/design/Beta.jsx'], banner:combined?{js:fs.readFileSync('scripts/design/legacy-return.banner','utf8')}:undefined, footer:combined?{js:'}'}:undefined, bundle:true, minify:true, outfile:path.join(output,'app.js'),loader:{'.js':'jsx'},
    define:{...define,'process.env.NODE_ENV':'"production"'},
  });
  fs.writeFileSync(path.join(output,'index.html'),`<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' ${url}; font-src 'self'; worker-src 'self' blob:; img-src 'self' blob: data:; base-uri 'none'; form-action 'self'"><title>Settleroo — Split utility bills for shared homes</title><meta name="description" content="See how move-in dates change each resident’s share. Combine electricity, gas and internet into one clear monthly statement per resident."><link rel="canonical" href="https://settleroo.netlify.app/"><link rel="preload" href="/dm-sans.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/ui.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>`);
  await esbuild.build({entryPoints:['functions/accounts.mjs'],bundle:true,format:'esm',platform:'node',target:'node20',outfile:'dist/functions/accounts.mjs',define,
    banner:{js:"import { createRequire as createRequireNode } from 'node:module'; const require = createRequireNode(import.meta.url);"}});
}
build().catch(e=>{console.error(e);process.exitCode=1});
