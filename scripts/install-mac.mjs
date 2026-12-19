import {execFileSync} from 'node:child_process';
import {existsSync,lstatSync,readFileSync} from 'node:fs';
import {homedir,release} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyLocal,checkLocalReader} from './mac-signing.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const directory=join(homedir(),'Applications');
const app=join(directory,'Codex Usage.app');
const {version}=JSON.parse(readFileSync(join(root,'package.json'),'utf8'));
const run=(file,args)=>execFileSync(file,args,{cwd:root,stdio:'inherit'});

function install() {
  if (process.argv.slice(2).some(arg=>arg!=='--no-open')) throw new Error('Usage: npm run install:mac [-- --no-open]');
  if (process.platform!=='darwin' || parseInt(release())<23) throw new Error('macOS 14 or later is required.');
  if (process.getuid()===0) throw new Error('Install as the desktop user without sudo.');
  const [major,minor]=process.versions.node.split('.').map(Number);
  if (major<22 || (major===22 && minor<13)) throw new Error('Node.js 22.13 or later with npm is required.');
  if (lstatSync(app,{throwIfNoEntry:false})) {
    verifyLocal(app);
    const field=key=>execFileSync('/usr/bin/plutil',['-extract',key,'raw','-o','-',join(app,'Contents/Info.plist')],{encoding:'utf8'}).trim();
    const installed=field('CFBundleShortVersionString');
    if (installed.localeCompare(version,'en',{numeric:true})>0) throw new Error('A newer version is installed. Update this checkout first.');
    // Re-running the same installer should not change the local signature.
    if (installed===version && field('ToolboxNode')===process.execPath) {
      checkLocalReader(app);
      console.log('Already installed: '+app+' ('+version+')');
      return;
    }
  }
  try {
    execFileSync('/usr/bin/xcode-select',['-p'],{stdio:'pipe'});
    execFileSync('/usr/bin/xcrun',['--find','swiftc'],{stdio:'pipe'});
    const sdk=execFileSync('/usr/bin/xcrun',['--sdk','macosx','--show-sdk-version'],{encoding:'utf8'});
    if (!(parseInt(sdk)>=14)) throw new Error();
  } catch {
    throw new Error('Install or update Apple Command Line Tools (macOS 14 SDK or later) with xcode-select --install, then retry.');
  }
  // Never run npm ci over a developer's existing node_modules.
  if (!lstatSync(join(root,'node_modules'),{throwIfNoEntry:false})) {
    run('npm',['ci','--ignore-scripts','--include=dev','--include=optional','--no-audit','--no-fund']);
  }
  if (!['esbuild','gpt-tokenizer'].every(name=>existsSync(join(root,'node_modules',name,'package.json')))) {
    throw new Error('Incomplete dependencies. Retry in a fresh checkout.');
  }
  run(process.execPath,['scripts/build-mac.mjs','--local','--out',directory]);
  verifyLocal(app);
}

try {
  install();
  if (!process.argv.includes('--no-open')) run('/usr/bin/open',[app]);
} catch (error) {
  console.error('Codex Usage: '+error.message);
  process.exitCode=1;
}
