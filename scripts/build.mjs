import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../plugins/codex-toolbox/',import.meta.url));
const at = name=>root+name;
await mkdir(at('dist'),{recursive:true});
const base = {metafile:true,bundle:true,minify:true,legalComments:'inline',logLevel:'warning'};
const [client,view,css,server] = await Promise.all([
  build({...base,entryPoints:[at('ui/panel.js')],write:false,platform:'browser',target:'chrome123',format:'iife'}),
  readFile(at('ui/index.html'),'utf8'),
  readFile(at('ui/panel.css'),'utf8'),
  build({...base,entryPoints:[at('server/main.mjs')],outfile:at('dist/main.mjs'),
    platform:'node',target:'node22.13',format:'esm',
    banner:{js:"import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);"}})
]);
const page=view.replace('/* PANEL_STYLES */',()=>css)
  .replace('/* PANEL_SCRIPT */',()=>client.outputFiles[0].text.replaceAll(/<\/script/gi,'<\\/script'));
await writeFile(at('dist/panel.html'),page);
console.log('Panel built (' + Math.ceil(Buffer.byteLength(page)/1024) + ' KiB)');

// Keep licenses alongside the distributable. The plugin runs without a node_modules directory.
const packages = new Set();
for (const bundle of [client,server]) {
  for (const output of Object.values(bundle.metafile.outputs)) {
    for (const input of Object.keys(output.inputs)) {
      const name = input.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)/)?.[1];
      if (name) packages.add(name);
    }
  }
}
const notices=[];
for (const name of [...packages].sort()) {
  const dir=new URL('../node_modules/'+name+'/',import.meta.url);
  const {version}=JSON.parse(await readFile(new URL('package.json',dir),'utf8'));
  const license=await readFile(new URL('LICENSE',dir),'utf8');
  notices.push(name+' '+version+'\n\n'+license.trimEnd().replace(/[ \t]+$/gm,''));
}
await writeFile(at('dist/THIRD-PARTY-NOTICES.txt'),notices.join('\n\n---------------------\n\n')+'\n');
