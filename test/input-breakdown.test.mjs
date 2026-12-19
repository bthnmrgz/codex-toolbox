import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {createDesktop} from '../macos/library.mjs';
import assert from 'node:assert/strict';
import {appendFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {rollout,record} from './fixtures.mjs';
import {usageReader} from '../plugins/codex-toolbox/server/usage.mjs';
import {inputBreakdownReader} from '../macos/input-breakdown.mjs';

const id='01a12345-6789-7abc-9abc-111111111111';
const other='01a12345-6789-7abc-9abc-222222222222';
const first='01a12345-6789-7abc-9abc-333333333333';
const second='01a12345-6789-7abc-9abc-444444444444';
const start=Date.parse('2026-12-15T12:16:02Z');
const line=(type,payload,at=0)=>JSON.stringify({timestamp:new Date(start+at*1000).toISOString(),type,payload})+'\n';
const item=(turn_id,item)=>line('event_msg',{type:'item_completed',thread_id:id,turn_id,item});
const begin=(turn_id,text)=>line('event_msg',{type:'task_started',turn_id,root_turn_id:turn_id})+
  item(turn_id,{type:'UserMessage',id:'user-'+turn_id,content:[{type:'text',text}]});
function count(input,cached,output=10) {
  return {input_tokens:input,cached_input_tokens:cached,output_tokens:output,total_tokens:input+output};
}
function usage(n,turn_id,usage,thread_token_usage=usage,thread_id=id) {
  return line('token_usage_record',{thread_id,turn_id,root_turn_id:turn_id,response_id:'resp_'+n,
    usage,thread_token_usage},n);
}
function reported(last,total=last,n=1) {
  return line('event_msg',{type:'token_count',info:{last_token_usage:last,total_token_usage:total}},n);
}
function fixture(t) {
  const home=mkdtempSync(join(tmpdir(),'toolbox-input-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const path=rollout(home,id);
  const totals=usageReader(home),read=inputBreakdownReader(home);
  return {path,home,append:data=>appendFileSync(path,data),detail:()=>read(id,totals(id)),read,totals};
}

test('attributes the next request to a command result and reconciles both turns with the chat total',t=>{
  const {append,detail,totals}=fixture(t);
  const a=count(100,30),b=count(250,210),c=count(350,270);
  const ab=count(350,240,20),abc=count(700,510,30);
  append(begin(first,'Kodumu incele')+
    line('response_item',{type:'custom_tool_call',call_id:'call1',name:'exec',input:'PRIVATE_ARGUMENTS'})+
    usage(1,first,a)+
    item(first,{type:'CommandExecution',id:'cmd1',command:'PRIVATE_COMMAND',
      parsed_cmd:[{type:'unknown',cmd:'PRIVATE_ARGUMENTS'}],aggregated_output:'PRIVATE_RESULT'})+
    line('response_item',{type:'custom_tool_call_output',call_id:'call1',output:'PRIVATE_RESULT'})+
    reported(a)+usage(2,first,b,ab)+reported(b,ab,2)+
    begin(second,'Sonucu özetle')+usage(3,second,c,abc)+reported(c,abc,3));
  const result=detail();
  assert.equal(result.unmapped,0);
  assert.equal(result.turns.length,2);
  const turns=result.turns.toSorted((x,y)=>x.order-y.order);
  assert.deepEqual(turns.map(turn=>turn.calls.map(c=>c.input)),[[100,250],[350]]);
  assert.equal(turns[0].calls[0].kind,'message');
  assert.equal(turns[0].calls[1].kind,'command');
  assert.equal(turns[0].calls[1].at,start/1000+2);
  const calls=turns.flatMap(turn=>turn.calls);
  assert.equal(calls.reduce((sum,c)=>sum+c.input,0),totals(id).total.input);
  assert.equal(calls.reduce((sum,c)=>sum+c.cached,0),totals(id).total.cached);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_/);
});

test('counts only unique, valid calls for the exact thread and never a compaction copy',t=>{
  const {append,detail}=fixture(t);
  const a=count(90,10),b=count(120,80),total=count(210,90,20);
  const one=usage(1,first,a);
  append(one+reported(a)+one+reported(a)+
    usage(4,first,count(50,0),count(140,10,20),other)+
    line('compacted',{latest_token_usage_record:JSON.parse(one).payload})+
    '{"type":"token_usage_record","payload":bad}\n'+
    usage(5,first,count(-1,0),total)+usage(2,first,b,total)+reported(b,total,2));
  const result=detail();
  assert.equal(result.unmapped,0);
  assert.deepEqual(result.turns.flatMap(turn=>turn.calls.map(c=>c.input)),[90,120]);
});

test('keeps missing history separate instead of charging it to the first available request',t=>{
  const {append,detail}=fixture(t);
  const last=count(65,40),total=count(965,650,70);
  append(usage(7,first,last,total)+reported(last,total,7));
  const result=detail();
  assert.equal(result.unmapped,900);
  assert.deepEqual(result.turns[0].calls.map(c=>c.input),[65]);
});

test('waits for both a complete usage record and a reported total before adding an in-flight call',t=>{
  const {append,detail}=fixture(t);
  const a=count(55,10),b=count(75,40),total=count(130,50,20);
  const next=usage(2,first,b,total);
  append(usage(1,first,a)+reported(a)+next.slice(0,-1));
  const values=()=>detail().turns.flatMap(turn=>turn.calls.map(c=>c.input));
  assert.deepEqual(values(),[55]);
  append('\n');
  assert.deepEqual(values(),[55]);
  append(reported(b,total,2));
  assert.deepEqual(values(),[55,75]);
  assert.deepEqual(values(),[55,75]);
});

test('clears stale details on truncation and validates ownership even against a previous usage snapshot',t=>{
  const {path,home,append,detail,totals,read}=fixture(t);
  const a=count(990,880),b=count(25,5);
  append(begin(first,'Önce')+usage(1,first,a)+reported(a));
  assert.equal(detail().turns[0].calls[0].input,990);
  rollout(home,id);
  append(usage(2,second,b)+reported(b));
  assert.deepEqual(detail().turns.flatMap(turn=>turn.calls.map(c=>c.input)),[25]);
  const snapshot=totals(id);
  writeFileSync(path,line('session_meta',{id:other})+usage(2,second,b)+reported(b));
  assert.equal(read(id,snapshot),null);
});

test('legacy token_count alone never invents a request breakdown or borrows a neighboring chat',t=>{
  const {home,append,detail}=fixture(t);
  const a=count(120,30);
  append(record(10));
  appendFileSync(rollout(home,other),usage(1,first,a,a,other)+reported(a));
  assert.equal(detail(),null);
});

test('unknown cache usage stays unknown across a large tool output split over multiple reads',t=>{
  const {append,detail}=fixture(t);
  const a=count(100,undefined),b=count(100,0),total=count(200,undefined,20);
  append(usage(1,first,a)+reported(a)+
    line('response_item',{type:'function_call_output',call_id:'big',output:'PRIVATE_'+('x'.repeat(2*1024*1024))})+
    usage(2,first,b,total)+reported(b,total,2));
  const result=detail();
  assert.equal(result.unmapped,0);
  assert.deepEqual(result.turns[0].calls.map(c=>c.cached),[null,0]);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_/);
});

test('parallel results contribute one request and sensitive turn captions stay out of the report',t=>{
  const {append,detail}=fixture(t);
  const a=count(120,60),b=count(200,120),total=count(320,180,20);
  append(begin(first,'API key PRIVATE_TOKEN')+usage(1,first,a)+reported(a)+
    item(first,{type:'CommandExecution',command:'PRIVATE_COMMAND'})+
    item(first,{type:'FileChange',id:'file1'})+
    line('response_item',{type:'function_call_output',call_id:'call1',output:'PRIVATE_TEXT'})+
    line('response_item',{type:'function_call_output',call_id:'call2',output:'PRIVATE_RESULT'})+
    usage(2,first,b,total)+reported(b,total,2));
  const result=detail();
  assert.deepEqual(result.turns[0].calls.map(c=>c.input),[120,200]);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_/);
});

test('inconsistent chat and request cache counters suppress the contradictory report',t=>{
  const {append,detail}=fixture(t);
  const a=count(100,80);
  append(usage(1,first,a)+reported(a,count(100,40)));
  assert.equal(detail(),null);
});

test('compaction-only input does not displace actual requests or inflate the displayed total',t=>{
  const {append,detail}=fixture(t);
  const a=count(300,140),extra=count(155,87),b=count(70,30);
  append(usage(1,first,a)+reported(a)+usage(2,first,extra,count(455,227))+
    line('compacted',{latest_token_usage_record:JSON.parse(usage(2,first,extra)).payload})+
    reported(count(0,0),a)+item(first,{type:'ContextCompaction'})+
    usage(3,first,b,count(525,257))+reported(b,count(370,170)));
  const result=detail();
  assert.equal(result.unmapped,0);
  assert.deepEqual(result.turns[0].calls.map(c=>c.input),[300,70]);
  assert.equal(result.turns[0].calls[1].kind,'context');
});

test('reads expose source filenames and known command names but never paths or arguments',t=>{
  const {append,detail}=fixture(t);
  const a=count(30,20);
  for (const [n,cmd] of [{type:'read',name:'App.swift',path:'/PRIVATE_FOLDER/App.swift'},
      {type:'unknown',cmd:'git diff PRIVATE_ARGUMENTS'},{type:'read',name:'../PRIVATE_FOLDER/Bad.swift'}].entries()) {
    const total=count((n+1)*30,(n+1)*20);
    append(item(first,{type:'CommandExecution',parsed_cmd:[cmd]})+usage(n,first,a,total)+reported(a,total));
  }
  const result=detail();
  assert.deepEqual(result.turns[0].calls.map(c=>c.detail),['App.swift','git diff',undefined]);
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_/);
});

test('the desktop loads the tree only for an explicit request with matching account, route and input',async t=>{
  const {home,path,append}=fixture(t);
  const a=count(10,3);
  append(begin(first,'Menüyü incele')+usage(1,first,a)+reported(a));
  const index=new DatabaseSync(join(home,'state_5.sqlite'));
  const settings=new DatabaseSync(join(home,'.codex-global-state.sqlite'));
  const app=createDesktop(home);
  t.after(()=>{app.close();index.close();settings.close()});
  index.exec("CREATE TABLE threads(id TEXT,source TEXT,thread_source TEXT,agent_path TEXT,creator_user_id TEXT,creator_account_id TEXT,rollout_path TEXT,archived INTEGER,updated_at INTEGER)");
  const add=index.prepare("INSERT INTO threads VALUES(?,'vscode','user',NULL,'tester',?,?,0,1)");
  add.run(id,'personal',path);
  add.run(other,'personal',rollout(home,other));
  settings.exec("CREATE TABLE settings(scope TEXT,key TEXT,value TEXT,PRIMARY KEY(scope,key))");
  const set=settings.prepare('INSERT OR REPLACE INTO settings VALUES(?,?,?)');
  const owner='a'.repeat(64);
  set.run('global','electron-renderer-content-owner',JSON.stringify(owner));
  const route=chat=>set.run('electron-owner-atoms:'+owner,'desktop-last-route-v1',JSON.stringify('/local/'+chat));
  route(id);
  const req={op:'inputBreakdown',thread:id,follow:true,expectedInput:10};
  assert.equal(app.run({op:'state',follow:true}).breakdown,undefined);
  const details=app.run(req);
  assert.equal(details.breakdown.turns[0].label,'Menüyü incele');
  assert.match(details.question,/Toplam girdi 10 /);
  assert.doesNotMatch(details.question,/Menüyü|incele|01a12345/);
  assert.equal(app.run({op:'state',follow:true}).question,undefined);
  assert.equal(app.run({...req,expectedInput:9}).question,undefined);
  assert.equal(app.run({...req,expectedInput:9}).breakdown,null);
  const sources={...req,op:'sourceUsage'};
  assert.deepEqual((await app.run(sources)).sources.items,[]);
  route(other);
  assert.equal((await app.run(sources)).sources,null);
  assert.deepEqual((await app.run({...sources,follow:false})).sources.items,[]);
  assert.equal(app.run(req).breakdown,null);
  assert.equal(app.run(req).question,undefined);
  assert.equal(app.run({...req,follow:false}).breakdown.unmapped,0);
  index.prepare("update threads set creator_account_id='other' where id=?").run(other);
  assert.equal(app.run({...req,follow:false}).breakdown,null);
  assert.equal((await app.run({...sources,follow:false})).sources,null);
});
