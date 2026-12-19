import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, appendFileSync, writeFileSync, renameSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { usageReader } from '../plugins/codex-toolbox/server/usage.mjs';
import { rollout,record } from './fixtures.mjs';

const id='01a12345-6789-7abc-9abc-111111111111';
const other='01a12345-6789-7abc-9abc-222222222222';
function setup(t) {
  const home=mkdtempSync(join(tmpdir(),'codex-toolbox-tests-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  return {home,read:usageReader(home)};
}
test('never guesses the latest thread, rejects paths, checks the file owner',t=>{
  const {home,read}=setup(t);
  rollout(home,other,45);
  assert.equal(read(id),null);
  assert.equal(read('../'+other),null);
  assert.equal(read(null),null);
  const file=rollout(home,id,1);
  writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id:other}})+'\n'+record(90));
  assert.equal(read(id),null);
  assert.equal(read(other).last.input,45);
});
test('ignores partial/truncated lines, lookalike events, and empty samples',t=>{
  const {home,read}=setup(t);
  const file=rollout(home,id,null);
  assert.equal(read(id),null);
  appendFileSync(file,record(50)+record(68));
  appendFileSync(file,JSON.stringify({type:'event_msg',payload:{type:'token_count',info:null}})+'\n');
  appendFileSync(file,record(71).replace('event_msg','response_item')+'malformed\n');
  appendFileSync(file,record(73).slice(0,-1));
  assert.equal(read(id).last.input,68);
  assert.equal(read(id).total.input,68*12);
  appendFileSync(file,'\n');
  assert.equal(read(id).last.input,73);
  assert.equal(read(id).last.cached,36);
  assert.equal(read(id).window,256000);
});
test('uses bounded reads for large events and lines split across chunks',t=>{
  const {home,read}=setup(t);
  const file=rollout(home,id,0);
  assert.equal(read(id).total.input,0);
  appendFileSync(file,record(99)+'y'.repeat(2*1024*1024+65435)+'\n');
  assert.equal(read(id).last.input,99);
  appendFileSync(file,'x'.repeat(5*1024*1024)+'\n'+record(2));
  assert.equal(read(id).last.input,2);
  renameSync(file,file+'.old');
  assert.equal(read(id),null);
});
test('resolves a matching path via read-only index for a non-v7 id',t=>{
  const {home,read}=setup(t);
  const legacy=id.replace('-7abc','-4abc');
  const file=rollout(home,legacy,1024);
  const db=new DatabaseSync(join(home,'state_6.sqlite'));
  db.exec('CREATE TABLE threads (id TEXT,rollout_path TEXT)');
  db.prepare('INSERT INTO threads VALUES(?,?)').run(legacy,file);
  db.close();
  assert.equal(read(legacy).last.input,1024);
});
test('will not follow a rollout symlink outside of the session directory',t=>{
  const {home,read}=setup(t);
  const file=rollout(home,id,90);
  const outside=join(home,'rollout-elsewhere-'+id+'.jsonl');
  renameSync(file,outside);
  symlinkSync(outside,file);
  assert.equal(read(id),null);
});
