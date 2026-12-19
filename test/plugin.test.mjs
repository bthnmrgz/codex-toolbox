import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {appendFileSync,mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {rollout} from './fixtures.mjs';

const threadId='01a12345-6789-7abc-9abc-111111111111';

async function setup(t) {
  const home=mkdtempSync(join(tmpdir(),'toolbox-plugin-'));
  const client=new Client({name:'toolbox-test',version:'1.0.0'});
  t.after(async()=>{await client.close();rmSync(home,{recursive:true,force:true})});
  await client.connect(new StdioClientTransport({command:process.execPath,
    args:[resolve('plugins/codex-usage/dist/main.mjs')],env:{CODEX_HOME:home,HOME:home}}));
  const call=(meta,args={})=>client.callTool({name:'usage_state',arguments:args,_meta:meta});
  return {client,home,call};
}

test('only read-only tools and aggregate metrics are available to the host',async t=>{
  const {client,home,call}=await setup(t);
  rollout(home,threadId,1500);
  const {tools}=await client.listTools();
  assert.deepEqual(tools.map(t=>t.name).sort(),['open_usage','open_usage_file','usage_state']);
  assert.ok(tools.every(t=>t.annotations.readOnlyHint && !t.annotations.openWorldHint));
  await assert.rejects(call({},{threadId}),/Unexpected arguments/);
  for (const meta of [{},{threadId:'bad'}]) {
    assert.deepEqual((await call(meta))._meta.toolbox,{thread:null,usage:null,weekly:null,credits:null});
  }
  const {content,_meta:{toolbox}}=await call({threadId});
  assert.deepEqual(content,[]);
  assert.equal(toolbox.thread,threadId);
  assert.equal(toolbox.usage.total.input,18000);
  assert.match(toolbox.question,/Toplam girdi 18000/);
  assert.doesNotMatch(toolbox.question,new RegExp(threadId));
  assert.equal(toolbox.credits,null);
  assert.equal(toolbox.weekly,null);
  assert.deepEqual(readdirSync(home),['sessions']);
});

test('a real thread with no usage gets no question',async t=>{
  const {home,call}=await setup(t);
  rollout(home,threadId);
  const {toolbox}= (await call({threadId}))._meta;
  assert.equal(toolbox.thread,threadId);
  assert.equal(toolbox.question,undefined);
});

test('the panel reports Standard credits and this chat’s quota share without exposing text or account usage',async t=>{
  const {home,call}=await setup(t);
  const now=Math.floor(Date.now()/1000),resetsAt=now+3600;
  const file=rollout(home,threadId);
  const model='gpt-6.3-astra';
  const db=new DatabaseSync(join(home,'state_5.sqlite'));
  db.exec(`CREATE TABLE threads(id TEXT,source TEXT,thread_source TEXT,agent_path TEXT,
    creator_user_id TEXT,creator_account_id TEXT,rollout_path TEXT,updated_at INTEGER,model TEXT)`);
  db.prepare("INSERT INTO threads VALUES(?,'vscode','user',NULL,'demo','one',?,?,?)").run(threadId,file,now,model);
  db.close();
  const line=(type,payload,at)=>JSON.stringify({type,payload,timestamp:new Date(at*1000).toISOString()})+'\n';
  const tokens=n=>({input_tokens:n*120000,cached_input_tokens:n*100000,output_tokens:n*1000});
  const sample=(n,used,at)=>line('token_usage_record',{
    thread_id:threadId,turn_id:'a',response_id:'r'+n,model,usage:tokens(1),thread_token_usage:tokens(n)
  },at)+line('event_msg',{type:'token_count',info:{last_token_usage:tokens(1),total_token_usage:tokens(n)},
    rate_limits:{limit_id:'codex',plan_type:'pro',primary:{window_minutes:10080,used_percent:used,resets_at:resetsAt}}},at);
  appendFileSync(file,line('event_msg',{type:'item_completed',turn_id:'a',
    item:{type:'UserMessage',content:[{type:'text',text:'Synthetic private text'}]}},now-20)+sample(1,40,now-10));
  assert.equal((await call({threadId}))._meta.toolbox.weekly,null);
  appendFileSync(file,sample(2,43,now-5));
  const result=await call({threadId});
  assert.doesNotMatch(JSON.stringify(result),/Synthetic private text|usedPercent/);
  const {weekly,credits,usage,question}=result._meta.toolbox;
  assert.equal(weekly.chatPercent,3);
  assert.equal(weekly.resetsAt,resetsAt);
  assert.equal(weekly.comparison.model,'GPT-6.3 Astra');
  assert.deepEqual(weekly.comparison.rows.find(row=>row.current),{plan:'Pro 200',percent:3,current:true});
  assert.ok(weekly.comparison.rows[0].percent>33 && weekly.comparison.rows[0].percent<34);
  assert.equal(credits.total,12);
  assert.equal(credits.apiUSD,0.48);
  assert.deepEqual(usage.total,{input:240000,cached:200000,output:2000});
  assert.match(question,/Toplam girdi 240000/);
  assert.match(question,/Kullanıcı mesajları sonrası 1 isteğin toplam girdideki payı yaklaşık %50/);
  assert.doesNotMatch(question,/gpt-|demo|Synthetic private text|pro\b/);
});
