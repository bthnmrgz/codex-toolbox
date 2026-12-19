import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema, ReadResourceRequestSchema, McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { z } from 'zod';
import { historyScope } from '../../../macos/history.mjs';
import { inputBreakdownReader } from '../../../macos/input-breakdown.mjs';
import { usageQuestion } from '../../../macos/explain.mjs';
import { chatShareReader } from '../../../macos/weekly.mjs';
import { threadKey, usageReader } from './usage.mjs';

const home = resolve(process.env.CODEX_HOME || homedir()+'/.codex');
const readUsage = usageReader(home);
const readShare = chatShareReader(home);
const readDetails = inputBreakdownReader(home);
const manifest = JSON.parse(readFileSync(new URL('../.codex-plugin/plugin.json',import.meta.url),'utf8'));
const server = new Server({name:manifest.name, version:manifest.version, title:manifest.interface.displayName},
  {capabilities:{tools:{},resources:{}}});
const uri = 'ui://codex-usage/panel-' + manifest.version + '.html';
const resource = {
  uri, name:manifest.interface.displayName, mimeType:'text/html;profile=mcp-app',
  _meta:{
    ui:{csp:{connectDomains:[],resourceDomains:[]},prefersBorder:false},
    'openai/ui':{preferredDisplayMode:'fullscreen',availableDisplayModes:['inline','fullscreen']}
  }
};
server.setRequestHandler(ListResourcesRequestSchema,()=>({resources:[resource]}));
server.setRequestHandler(ListResourceTemplatesRequestSchema,()=>({resourceTemplates:[]}));
server.setRequestHandler(ReadResourceRequestSchema,({params})=>{
  if (params.uri !== uri) throw new McpError(ErrorCode.InvalidParams,'Unknown panel');
  const html = readFileSync(new URL('./panel.html',import.meta.url),'utf8');
  return {contents:[{...resource,text:html}]};
});

const open = z.strictObject({});
// This is a launcher, not a file reader. Never resolve the host's opaque URI.
const launch = z.strictObject({file:z.strictObject({
  name:z.union([z.string().endsWith('.codexusage'),z.string().endsWith('.codextoolbox')]),resourceUri:z.string().trim().min(1)
})});
const appOnly = {ui:{visibility:['app']}};
const readOnly = {readOnlyHint:true,destructiveHint:false,openWorldHint:false};
const inputSchema = schema => z.toJSONSchema(schema,{target:'draft-7',io:'input'});
const tools = [
  {
    name:'open_usage',title:manifest.interface.displayName,
    description:'Open the usage and weekly quota panel for the current Codex chat.',
    inputSchema:inputSchema(open),annotations:readOnly,
    _meta:{ui:{resourceUri:uri}, 'openai/ui':{entrypoints:[{type:'thread'}]},
      'openai/outputTemplate':uri, 'openai/widgetAccessible':true}
  },
  {
    name:'open_usage_file',title:manifest.interface.displayName,
    description:'Open chat usage from a .codexusage shortcut.',
    inputSchema:inputSchema(launch),annotations:readOnly,
    _meta:{ui:{resourceUri:uri,visibility:['app']},
      'openai/ui':{entrypoints:[{type:'file',extensions:['.codexusage','.codextoolbox']}]}}
  },
  {
    name:'usage_state',title:'Refresh chat usage',
    description:'Refresh this panel. Usage is limited to the calling thread.',
    inputSchema:inputSchema(open),annotations:readOnly,_meta:appOnly
  }
];
server.setRequestHandler(ListToolsRequestSchema,()=>({tools}));

// Only the host can select the thread. The UI receives metrics, never turn details.
server.setRequestHandler(CallToolRequestSchema,({params})=>{
  const {name, arguments:args={}} = params;
  if (!tools.some(t=>t.name===name)) throw new McpError(ErrorCode.MethodNotFound,'Unknown tool');
  const schema = name==='open_usage_file' ? launch : open;
  if (!schema.safeParse(args).success) throw new McpError(ErrorCode.InvalidParams,'Unexpected arguments');
  const thread = threadKey(params._meta?.threadId);
  const usage = readUsage(thread);
  const scope = usage && historyScope(home,thread);
  const weekly = scope ? readShare(thread,thread) : null;
  const details = scope ? readDetails(thread,usage,scope) : null;
  const credits = details?.credits ?? null;
  const question = usageQuestion(usage,details);
  return {
    content:name==='open_usage' ? [{type:'text',text:'Codex Usage ready.'}] : [],
    _meta:{toolbox:{thread,usage,weekly,credits,...(question ? {question} : {})}}
  };
});
await server.connect(new StdioServerTransport());
