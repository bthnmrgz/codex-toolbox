import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

if (process.platform!=='darwin') throw new Error('macOS gerekir.');
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const root=mkdtempSync(join(tmpdir(),'toolbox-auto-'));
const file=name=>join(root,name);
const id='local.codextoolbox.fixture-'+randomUUID().toLowerCase();
const env={TEST_CODEX_ID:id+'.host',TEST_TOOLBOX_ID:id+'.library',
  TEST_TOOLBOX_PATH:file('Library.app'),TEST_PAUSE_FILE:file('paused')};
const swift=(src,output)=>execFileSync('xcrun',['swiftc','-swift-version','5','-D','AUTO_START_TEST',
  '-parse-as-library','-module-cache-path',file('cache'),'macos/AutoStart.swift',src,'-o',file(output)],{stdio:'inherit'});

function fixture(app,role,bundleID) {
  const contents=join(app,'Contents');
  mkdirSync(join(contents,'MacOS'),{recursive:true});
  copyFileSync(file('Fixture'),join(contents,'MacOS','Fixture'));
  const plist=join(contents,'Info.plist');
  writeFileSync(plist,JSON.stringify({CFBundleIdentifier:bundleID,CFBundleExecutable:'Fixture',
    CFBundleName:role,CFBundlePackageType:'APPL',LSUIElement:true,FixtureRole:role,FixtureEnvironment:env}));
  execFileSync('/usr/bin/plutil',['-convert','xml1',plist]);
  execFileSync('/usr/bin/codesign',['--force','--sign','-',app],{stdio:'pipe'});
}

let watcher;
function watch() {
  watcher=spawn(file('Watcher'),[],{env:{...process.env,...env},stdio:'inherit'});
}
async function stopWatcher() {
  if (watcher?.pid && watcher.exitCode===null && !watcher.signalCode) {
    const done=once(watcher,'exit');
    watcher.kill();
    await done;
  }
}
const starts=role=>readdirSync(root).filter(n=>n.startsWith(role+'.')).map(n=>Number(n.split('.')[1]));
function alive(pid) {
  try { process.kill(pid,0); return true; }
  catch (error) { if (error.code==='ESRCH') return false; throw error; }
}
async function until(predicate,label) {
  const deadline=Date.now()+15000;
  while (!predicate()) {
    assert.ok(Date.now()<deadline,'Timed out: '+label);
    await sleep(100);
  }
}
async function launchHost() {
  const prior=starts('host');
  // Launch a fresh fixture even if macOS is still retiring the previous process.
  execFileSync('/usr/bin/open',['-n','-g',file('Host.app')]);
  await until(()=>starts('host').some(pid=>!prior.includes(pid) && alive(pid)),'host launch');
  return starts('host').find(pid=>!prior.includes(pid) && alive(pid));
}
async function stop(role,how='quit') {
  const active=starts(role).filter(alive);
  assert.equal(active.length,1,'expected a single running '+role);
  writeFileSync(file(active[0]+'.'+how),'');
  await until(()=>!alive(active[0]),role+' exit');
}
async function expectLaunch(count) {
  await until(()=>starts('toolbox').length>=count,'toolbox launch '+count);
  assert.equal(starts('toolbox').length,count);
  const active=starts('toolbox').filter(alive);
  assert.equal(active.length,1);
  return active[0];
}
async function expectAutoQuit(pid) {
  await until(()=>!alive(pid),'automatic toolbox exit');
  assert.ok(existsSync(file(pid+'.host-exit')),'toolbox must exit via the Codex observer');
  assert.ok(!existsSync(env.TEST_PAUSE_FILE),'automatic exit must not register a manual quit');
  assert.ok(!starts('toolbox').some(alive),'toolbox left running after Codex exit');
}
async function expectIdle(count,ms=2500) {
  await sleep(ms);
  assert.ok(watcher.exitCode===null && !watcher.signalCode,'watcher exited');
  assert.equal(starts('toolbox').length,count,'unexpected toolbox launch');
}

try {
  swift('test/AutoFixture.swift','Fixture');
  swift('macos/Watcher.swift','Watcher');
  fixture(file('Host.app'),'host',env.TEST_CODEX_ID);
  fixture(env.TEST_TOOLBOX_PATH,'toolbox',env.TEST_TOOLBOX_ID);
  watch();
  await expectIdle(0,1200);
  await launchHost();
  await expectLaunch(1);
  console.log('PASS  Wait for Codex and launch once');
  await stop('toolbox','unexpected');
  await expectLaunch(2);
  console.log('PASS  Recover from unexpected termination');
  await stop('toolbox');
  await expectIdle(2);
  await stopWatcher();
  watch();
  await expectIdle(2);
  console.log('PASS  Honor explicit quit even across watcher restarts');
  await stop('host');
  await launchHost();
  const toolbox=await expectLaunch(3);
  console.log('PASS  Reopen for a new Codex session');
  await stopWatcher();
  watch();
  await expectIdle(3);
  assert.ok(alive(toolbox),'watcher restart should preserve the existing toolbox');
  console.log('PASS  Keep the same toolbox process across watcher restarts');
  const second=await launchHost();
  writeFileSync(file(second+'.quit'),'');
  await until(()=>!alive(second),'second host exit');
  await expectIdle(3,1200);
  assert.ok(alive(toolbox),'keep the toolbox while one Codex instance remains');
  console.log('PASS  Keep running until the last Codex instance exits');
  await stop('host');
  await expectAutoQuit(toolbox);
  await expectIdle(3);
  console.log('PASS  Quit with Codex and remain closed without a host');
  await launchHost();
  const reopened=await expectLaunch(4);
  await stop('host','unexpected');
  await expectAutoQuit(reopened);
  await expectIdle(4);
  console.log('PASS  Relaunch with Codex and quit when Codex unexpectedly exits');
  await stopWatcher();
  await launchHost();
  watch();
  await expectLaunch(5);
  console.log('PASS  Handle Codex already running at startup');
} catch (error) {
  console.error(readdirSync(root).filter(n=>/^\d+\.|^host\.|^toolbox\./.test(n)));
  throw error;
} finally {
  await stopWatcher();
  writeFileSync(file('stop'),'');
  try { await until(()=>!starts('host').concat(starts('toolbox')).some(alive),'fixture shutdown'); }
  finally { rmSync(root,{recursive:true,force:true}); }
}
