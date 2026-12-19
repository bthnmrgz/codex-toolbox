import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {homedir} from 'node:os';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {threadKey} from '../plugins/codex-usage/server/usage.mjs';

const info=JSON.parse(execFileSync('codex',['mcp','get','codex_usage','--json'],{encoding:'utf8'}));
const root=fileURLToPath(new URL('../plugins/codex-usage/',import.meta.url));
const {cwd,command,args}=info.transport;
assert.ok(info.enabled && command==='node');
assert.deepEqual(args,['./dist/main.mjs']);
for (const file of ['dist/main.mjs','dist/panel.html','.codex-plugin/plugin.json','.mcp.json']) {
  if (!readFileSync(resolve(cwd,file)).equals(readFileSync(resolve(root,file)))) throw new Error(file+' differs from the installed copy');
}
const threadId=threadKey(process.env.CODEX_THREAD_ID);
const home=process.env.CODEX_HOME||resolve(homedir(),'.codex');
const client=new Client({name:'toolbox-local-check',version:'1.0.0'});
const transport=new StdioClientTransport({command,args,cwd,env:{HOME:homedir(),CODEX_HOME:home,PATH:process.env.PATH}});
try {
  await client.connect(transport);
  const {tools}=await client.listTools();
  const meta=tools.find(t=>t.name==='open_usage')._meta;
  const {contents}=await client.readResource({uri:meta.ui.resourceUri});
  assert.ok(contents[0].text.includes('Chat usage'));
  const result=await client.callTool({name:'open_usage',arguments:{},_meta:threadId ? {threadId} : {}});
  assert.ok(!result.isError);
  assert.ok(contents[0].text.includes('Explain usage'));
  assert.ok(contents[0].text.includes('Compare'));
  const {thread,usage,weekly,credits,question}=result._meta.toolbox;
  assert.equal(thread,threadId);
  console.log(JSON.stringify({
    version:client.getServerVersion().version,installedBundleMatches:true,
    threadEntry:meta['openai/ui'].entrypoints[0].type==='thread',readOnly:tools.every(t=>t.annotations?.readOnlyHint),
    hasUsageQuestion:!!question,hasWeeklyShare:!!weekly,comparedPlans:weekly?.comparison?.rows.length ?? 0,hasStandardEstimate:!!credits,matchedCurrentThread:!!thread && thread===threadId,
    last:usage?.last?.input??null,total:usage?.total?.input??null,recordedAt:usage?.at??null
  }));
} finally {await client.close()}
