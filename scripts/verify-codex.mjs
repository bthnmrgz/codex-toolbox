import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync, existsSync, realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { record, rollout } from '../test/fixtures.mjs';

const repo=fileURLToPath(new URL('..',import.meta.url));
const home=mkdtempSync(join(tmpdir(),'toolbox-codex-'));
const env={...process.env,HOME:home,CODEX_HOME:home};
delete env.CODEX_THREAD_ID;
delete env.OPENAI_API_KEY;
delete env.CODEX_API_KEY;
const cli=args=>JSON.parse(execFileSync('codex',[...args,'--json'],{env,cwd:repo,encoding:'utf8'}));
const marketplace='codex-usage-local';
const pluginId='codex-usage@'+marketplace;
const server='codex_usage';

let proc;
try {
  cli(['plugin','marketplace','add',repo]);
  const install=cli(['plugin','add',pluginId]);
  assert.ok(existsSync(join(install.installedPath,'dist','panel.html')));
  console.log('PASS  Fresh Codex install in isolated home');
  proc=spawn('codex',['app-server','--stdio'],{env,cwd:repo,stdio:['pipe','pipe','ignore']});
  const requests=new Map();
  let next=0;
  function call(method,params={},notify=false) {
    const id=notify?undefined:++next;
    proc.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
    if (notify) return;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error(method+' timed out')),20000);
      requests.set(id,response=>{
        clearTimeout(timer);
        if (response.error) reject(new Error(method+' '+response.error.message));
        else resolve(response.result);
      });
    });
  }
  createInterface({input:proc.stdout}).on('line',line=>{
    const res=JSON.parse(line);
    if (requests.has(res.id)) {
      requests.get(res.id)(res);
      requests.delete(res.id);
    }
  });
  const info=await call('initialize',{clientInfo:{name:'toolbox_smoke',version:'1.0.0'},capabilities:{experimentalApi:true}});
  assert.equal(realpathSync(info.codexHome),realpathSync(home));
  call('initialized',{},true);
  const start=async()=> (await call('thread/start',{cwd:repo,ephemeral:true,sandbox:'read-only',approvalPolicy:'never'})).thread.id;
  const first=await start();
  const second=await start();
  assert.notEqual(first,second);
  const file=rollout(home,first,1083);
  rollout(home,second,707);
  const tool=async(threadId,name,args={},meta={})=>{
    const result=await call('mcpServer/tool/call',{threadId,server,tool:name,arguments:args,_meta:meta});
    assert.ok(!result.isError,JSON.stringify(result.content));
    assert.deepEqual(result.content,name==='open_usage'?[{type:'text',text:'Codex Usage ready.'}]:[]);
    const state=result._meta.toolbox;
    assert.equal(state.thread,threadId);
    return state;
  };
  const {data}=await call('mcpServerStatus/list',{threadId:first,serverName:server});
  const s=data.find(item=>item.name===server);
  assert.equal(s?.pluginId,pluginId);
  assert.equal(s?.runtimeStatus,'connected');
  const meta=s.tools.open_usage._meta;
  assert.deepEqual(meta['openai/ui'].entrypoints,[{type:'thread'}]);
  assert.deepEqual(Object.keys(s.tools).sort(),['open_usage','open_usage_file','usage_state']);
  assert.deepEqual(s.tools.usage_state._meta.ui.visibility,['app']);
  assert.ok(Object.values(s.tools).every(t=>t.annotations?.readOnlyHint));
  const resource=await call('mcpServer/resource/read',{threadId:first,server,uri:meta.ui.resourceUri});
  const page=resource.contents[0];
  assert.equal(page.mimeType,'text/html;profile=mcp-app');
  assert.ok(page.text.includes('Chat usage'));
  assert.equal(page._meta.ui.permissions,undefined);
  assert.equal(page._meta['openai/ui'].preferredDisplayMode,'fullscreen');
  console.log('PASS  Thread entrypoint and full HTML resource delivered over Codex app-server');
  const a=await tool(first,'open_usage',{}, {threadId:second});
  const b=await tool(second,'open_usage');
  assert.deepEqual(s.tools.open_usage_file._meta['openai/ui'].entrypoints,[{type:'file',extensions:['.codexusage','.codextoolbox']}]);
  const shortcut=await tool(second,'open_usage_file',{file:{name:'Usage.codexusage',resourceUri:'host-resource://sample'}});
  assert.equal(shortcut.usage.last.input,707);
  assert.deepEqual(shortcut,b);
  const oldShortcut=await tool(second,'open_usage_file',{file:{name:'Usage.codextoolbox',resourceUri:'host-resource://sample'}});
  assert.deepEqual(oldShortcut,b);
  console.log('PASS  Both file shortcuts open the same panel in their own thread');
  assert.equal(a.usage.last.input,1083);
  assert.equal(b.usage.last.input,707);
  assert.match(a.question,/Toplam girdi 12996/);
  assert.match(b.question,/Toplam girdi 8484/);
  assert.ok(!a.question.includes(first) && !a.question.includes(second));
  appendFileSync(file,record(2222));
  const updated=await tool(first,'usage_state');
  assert.equal(updated.usage.total.input,26664);
  assert.match(updated.question,/Toplam girdi 26664/);
  assert.equal((await tool(second,'usage_state')).usage.last.input,707);
  console.log('PASS  Two ephemeral Codex sessions, two distinct counters, live update and spoof rejection');
} finally {
  if (proc?.exitCode===null) {
    const exit=once(proc,'exit');
    proc.stdin.end();
    const stop=setTimeout(()=>proc.kill(),1200);
    await exit;
    clearTimeout(stop);
  }
  rmSync(home,{recursive:true,force:true});
}
