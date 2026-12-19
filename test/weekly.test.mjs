import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {rollout} from './fixtures.mjs';
import {weeklyReader,weeklySample} from '../macos/weekly.mjs';
import {createDesktop} from '../macos/library.mjs';

const id=n=>'01a12345-6789-7abc-9abc-'+String(n).padStart(12,'0');
const now=Math.floor(Date.now()/1000);
const reset=now+86400;
const window=(used,minutes=10080,at=reset)=>({window_minutes:minutes,used_percent:used,resets_at:at});
const event=(primary,secondary=null,at=now-10,extra={})=>({
  type:'event_msg',timestamp:new Date(at*1000).toISOString(),
  payload:{type:'token_count',info:null,rate_limits:{limit_id:'codex',plan_type:'ProMax',primary,secondary,...extra}}
});
const line=(...args)=>JSON.stringify(event(...args))+'\n';

function sample(used,at,total,{last=total,plan='promax',until=reset}={}) {
  const usage=([input,cached=0,output=0])=>({
    input_tokens:input,cached_input_tokens:cached,output_tokens:output,total_tokens:input+output
  });
  const item=event(window(used,10080,until),null,at,{plan_type:plan});
  item.payload.info={total_token_usage:usage(total),last_token_usage:usage(last),model_context_window:256000};
  return JSON.stringify(item)+'\n';
}

function fixture(t) {
  const home=mkdtempSync(join(tmpdir(),'toolbox-weekly-'));
  const db=new DatabaseSync(join(home,'state_5.sqlite'));
  const settings=new DatabaseSync(join(home,'.codex-global-state.sqlite'));
  let desktop;
  t.after(()=>{desktop?.close();settings.close();db.close();rmSync(home,{recursive:true,force:true})});
  db.exec(`CREATE TABLE threads(id TEXT,source TEXT,thread_source TEXT,agent_path TEXT,
    creator_user_id TEXT,creator_account_id TEXT,rollout_path TEXT,updated_at INTEGER,archived INTEGER,model TEXT)`);
  const insert=db.prepare("INSERT INTO threads VALUES(?,'vscode','user',?,?,?,?,?,0,?)");
  function add(n,body,{user='demo',account='one',agent=null,updated=now-10+n,model='gpt-6.3-astra'}={}) {
    const file=rollout(home,id(n));
    appendFileSync(file,body);
    insert.run(id(n),agent,user,account,file,updated,model);
    return file;
  }
  settings.exec('CREATE TABLE settings(scope TEXT,key TEXT,value TEXT,PRIMARY KEY(scope,key))');
  const set=settings.prepare('INSERT OR REPLACE INTO settings VALUES(?,?,?)');
  const owner='a'.repeat(64);
  set.run('global','electron-renderer-content-owner',JSON.stringify(owner));
  const route=n=>set.run('electron-owner-atoms:'+owner,'desktop-last-route-v1',JSON.stringify(n ? '/local/'+id(n):'/'));
  const state=pin=>{
    desktop??=createDesktop(home);
    return desktop.run(pin ? {op:'state',thread:id(pin)} : {op:'state',follow:true});
  };
  return {add,route,state,read:weeklyReader(home)};
}

test('weekly window can be primary or secondary, with exact plan, time and percentage',()=>{
  for (const used of [0,74.25,100]) {
    for (const pair of [[window(used),null],[window(85,300),window(used)]]) {
      assert.deepEqual(weeklySample(event(...pair)).quota,
        {plan:'promax',usedPercent:used,measuredAt:now-10,resetsAt:reset});
    }
  }
});

test('ignores unrelated limits and never derives a week from malformed or short windows',()=>{
  assert.equal(weeklySample(event(window(42),null,now,{limit_id:'other'})),null);
  assert.equal(weeklySample({...event(window(42)),type:'response_item'}),null);
  assert.equal(weeklySample({...event(window(42)),timestamp:'invalid'}),null);
  for (const value of [window(20,300),window(20,10079),window(20,10081),window(-1),window(101),
    window('70'),window(null),window(15,10080,now-20),window(15,10080,reset*1000)]) {
    assert.equal(weeklySample(event(value))?.quota??null,null);
  }
});

test('requires a complete line, rechecks cached quota at reset and reads the next period',t=>{
  const {add,read}=fixture(t);
  const file=add(1,line(window(34),null,now-30));
  appendFileSync(file,line(window(90),null,now-20,{limit_id:'other'})+line(window(42)).trimEnd());
  assert.equal(read(id(1),now*1000).usedPercent,34);
  appendFileSync(file,'\n');
  assert.equal(read(id(1),reset*1000-1).usedPercent,42);
  assert.equal(read(id(1),reset*1000),null);
  appendFileSync(file,line(window(0,10080,reset+604800),null,reset,{plan_type:'plus'}));
  assert.deepEqual(read(id(1),reset*1000),{usedPercent:0,plan:'plus',measuredAt:reset,resetsAt:reset+604800});
  appendFileSync(file,line(window(14,300,reset+60),null,reset+10));
  assert.equal(read(id(1),(reset+10)*1000),null);
});

test('the estimate follows the selected chat and never exposes the account percentage',t=>{
  const {add,route,state}=fixture(t);
  add(1,sample(50,now-200,[100])+sample(57,now-100,[200],{last:[100]}));
  add(2,sample(55,now-120,[300])+sample(60,now-80,[600],{last:[300]}));
  add(3,sample(90,now-60,[9000]),{user:'elsewhere'});
  add(4,sample(88,now-40,[8000]),{account:'two'});
  add(5,sample(99,now-20,[7000]),{agent:'worker'});
  route(1);
  assert.equal(state().usage.last.input,100);
  // The ten observed percentage points are split 1:3 across the two chats.
  const first=state().weekly;
  assert.equal(first.chatPercent,2.5);
  assert.equal('usedPercent' in first,false);
  assert.equal(first.plan,'promax');
  assert.equal(first.resetsAt,reset);
  route(2);
  assert.equal(state().usage.last.input,300);
  assert.equal(state().weekly.chatPercent,7.5);
  assert.deepEqual(state(1).weekly,first);
  for (const n of [3,4]) {
    route(n);
    assert.equal(state(1).weekly,null);
  }
  route(null);
  assert.equal(state(1).weekly,null);
  route(5);
  assert.equal(state().weekly,null);
});

test('Compare follows the selected model even when chats have identical weekly shares',t=>{
  const {add,route,state}=fixture(t);
  // Same weight on Astra and Sol. Split 10 points of growth evenly.
  add(1,sample(30,now-200,[100]));
  add(2,sample(40,now-100,[400]),{model:'gpt-6.2-sol'});
  route(1);
  const first=state().weekly.comparison;
  assert.equal(first.model,'GPT-6.3 Astra');
  assert.deepEqual(first.rows.find(row=>row.current),{plan:'Pro 500',percent:5,current:true});
  assert.ok(first.rows[0].percent>130 && first.rows[0].percent<131);
  route(2);
  const second=state().weekly.comparison;
  assert.equal(second.model,'GPT-6.2 Sol');
  assert.ok(second.rows[0].percent>243 && second.rows[0].percent<244);
  assert.deepEqual(state(1).weekly.comparison,first);
});

test('unsupported plans keep the chat share without any projected quotas',t=>{
  const {add,route,state}=fixture(t);
  const plan='business';
  add(1,sample(5,now-200,[100],{plan})+sample(9,now-100,[200],{plan,last:[100]}));
  route(1);
  const {weekly}=state();
  assert.equal(weekly.chatPercent,4);
  assert.equal(weekly.comparison,null);
});

test('uncached input, cached input and output use separate rates without counting duplicate snapshots',t=>{
  const {add,route,state}=fixture(t);
  // Each chat contributes the same weight: 100 × 20, 2000 × 1, or 20 × 100.
  add(1,sample(0,now-200,[100])+sample(4,now-120,[100]));
  add(2,sample(3,now-160,[2000,2000]));
  add(3,sample(9,now-80,[0,0,20]));
  for (const n of [1,2,3]) {
    route(n);
    assert.equal(state().weekly.chatPercent,3);
  }
});

test('plan changes and resets exclude prior totals but tolerate a small reset timestamp drift',t=>{
  const {add,route,state}=fixture(t);
  add(1,sample(2,now-400,[10000],{plan:'pro'})+
    sample(4,now-300,[20000],{until:reset+3600,last:[10000]})+
    sample(48,now-200,[20100],{until:reset+1,last:[100]})+
    sample(52,now-100,[20200],{last:[100]}));
  add(2,sample(56,now-80,[200]));
  add(3,sample(1,now-500,[50000],{until:reset+3600}));
  route(1);
  assert.equal(state().weekly.chatPercent,4);
  route(3);
  assert.equal(state().weekly,null);
});

test('no estimate until there is evidence of weekly growth and matching chat usage',t=>{
  const {add,route,state}=fixture(t);
  const file=add(1,sample(41,now-100,[100]));
  route(1);
  assert.equal(state().weekly,null);
  appendFileSync(file,sample(41,now-80,[200],{last:[100]}));
  assert.equal(state().weekly,null);
  appendFileSync(file,sample(44,now-60,[300],{last:[100]}));
  assert.equal(state().weekly.chatPercent,3);
  add(2,line(window(44),null,now-40));
  route(2);
  assert.equal(state().weekly,null);
});

test('a plan switch in an open chat replaces the estimate instead of carrying it forward',t=>{
  const {add,route,state}=fixture(t);
  const file=add(1,sample(50,now-100,[100])+sample(60,now-80,[200],{last:[100]}));
  route(1);
  assert.equal(state().weekly.chatPercent,10);
  const next={plan:'plus',last:[100]};
  appendFileSync(file,sample(20,now-60,[300],next));
  assert.equal(state().weekly,null);
  appendFileSync(file,sample(23,now-40,[400],next));
  const {weekly}=state();
  assert.equal(weekly.plan,'plus');
  assert.equal(weekly.chatPercent,3);
  assert.deepEqual(weekly.comparison.rows.find(row=>row.current),{plan:'Plus',percent:3,current:true});
});

test('a mismatched rollout owner or missing account cannot supply a weekly percentage',t=>{
  const {add,read}=fixture(t);
  const file=add(1,line(window(70)));
  assert.equal(read(id(1)).usedPercent,70);
  writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id:id(1),creator_user_id:'another'}})+'\n'+line(window(91)));
  assert.equal(read(id(1)),null);
  add(2,line(window(80)),{account:null});
  assert.equal(read(id(2)),null);
  assert.equal(read(id(3)),null);
});

test('large tool output preserves a verified reading until reset, but not after truncation',t=>{
  const {add,read}=fixture(t);
  const file=add(1,line(window(68)));
  assert.equal(read(id(1)).usedPercent,68);
  appendFileSync(file,'x'.repeat(800000)+'\n');
  assert.equal(read(id(1)).usedPercent,68);
  assert.equal(read(id(1),reset*1000),null);
  writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id:id(1)}})+'\n');
  assert.equal(read(id(1)),null);
});

test('a large tool result in the middle of a period does not hide the boundary or duplicate earlier usage',t=>{
  const {add,route,state}=fixture(t);
  const large=JSON.stringify({type:'response_item',payload:{output:'x'.repeat(1100000)}})+'\n';
  const file=add(1,sample(87,now-300,[900000],{plan:'pro'})+large+
    sample(30,now-200,[900100],{last:[100]})+large+sample(35,now-100,[900200],{last:[100]}));
  add(2,sample(40,now-80,[200]));
  route(1);
  assert.equal(state().weekly.chatPercent,5);
  appendFileSync(file,large);
  assert.equal(state().weekly.chatPercent,5);
  appendFileSync(file,sample(42,now-30,[900400],{last:[200]}));
  assert.equal(state().weekly.chatPercent,8);
  writeFileSync(file,JSON.stringify({type:'session_meta',payload:{id:id(1)}})+'\n');
  assert.equal(state().weekly,null);
});

test('a large first attachment in another chat keeps Compare available for both chats',t=>{
  const {add,route,state}=fixture(t);
  add(1,sample(30,now-200,[100]));
  const file=add(2,'');
  appendFileSync(file,'{"type":"response_item","payload":{"image":"');
  const part=Buffer.alloc(1024*1024,65);
  for(let i=0;i<19;i++) appendFileSync(file,part);
  appendFileSync(file,'"}}\n'+sample(40,now-100,[100]));
  for(const n of [1,2]){
    route(n);
    const {weekly}=state();
    assert.equal(weekly?.chatPercent,5);
    assert.equal(weekly.comparison.rows.find(row=>row.current).percent,5);
  }
});

test('a repeated total on plan change does not charge the last call twice',t=>{
  const {add,route,state}=fixture(t);
  add(1,sample(80,now-300,[1000],{plan:'pro'})+
    sample(40,now-200,[1000],{last:[600]})+sample(44,now-100,[1100],{last:[100]}));
  add(2,sample(48,now-80,[100]));
  route(1);
  assert.equal(state().weekly.chatPercent,4);
});

test('invalid usage never falls back to a global percentage',t=>{
  const {add,route,state}=fixture(t);
  add(1,sample(15,now-200,[100])+sample(18,now-100,[200],{last:[100]}));
  add(2,sample(23,now-80,[100,110]));
  route(2);
  assert.equal(state().weekly,null);
});
