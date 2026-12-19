import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {appendFileSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,statSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {localBundleID,verifyLocal,verifyUpgrade} from '../scripts/mac-signing.mjs';

// Only test in a throwaway user directory. Never open the UI or register a login item.
const root=fileURLToPath(new URL('../',import.meta.url));
const home=mkdtempSync(join(tmpdir(),'Codex Usage install-'));
const app=join(home,'Applications','Codex Usage.app');
const env={...process.env,HOME:home,CODEX_HOME:join(home,'empty'),TOOLBOX_SIGN_IDENTITY:'unused'};
const install=()=>execFileSync(process.execPath,['scripts/install-mac.mjs','--no-open'],
  {cwd:root,env,encoding:'utf8',stdio:'pipe'});
const plist=(name,key)=>execFileSync('/usr/bin/plutil',['-extract',key,'raw','-o','-',join(app,'Contents',name)],{encoding:'utf8'}).trim();

try {
  assert.match(install(),/PASS  Codex Usage and its bundled reader started/);
  verifyLocal(app);
  assert.equal(plist('Info.plist','CFBundleIdentifier'),localBundleID);
  assert.equal(plist('Library/LaunchAgents/'+localBundleID+'.watcher.plist','Label'),localBundleID+'.watcher');
  assert.throws(()=>verifyUpgrade(app,app));
  console.log('PASS  Local app and helper are separate from developer builds');

  const binary=join(app,'Contents/MacOS/CodexUsage');
  const before=statSync(binary);
  const repeat=install();
  assert.match(repeat,/PASS  Codex Usage and its bundled reader started/);
  assert.match(repeat,/Already installed/);
  assert.equal(statSync(binary).ino,before.ino);
  assert.equal(statSync(binary).mtimeMs,before.mtimeMs);
  console.log('PASS  Repeating installation preserves the same signed build');

  const other=join(home,'Other.app');
  renameSync(app,other);
  symlinkSync(other,app);
  assert.throws(install,/link or file/);
  verifyLocal(other);
  rmSync(app);
  mkdirSync(app);
  assert.throws(install,/Refusing to replace/);
  rmSync(app,{recursive:true});
  renameSync(other,app);
  const resource=join(app,'Contents/Resources/library.mjs');
  appendFileSync(resource,'\n// test-only change');
  assert.throws(install,/Refusing to replace/);
  assert.ok(readFileSync(resource,'utf8').endsWith('test-only change'));
  console.log('PASS  Linked, unrelated and modified destinations are left alone');
} finally {
  rmSync(home,{recursive:true,force:true});
}
