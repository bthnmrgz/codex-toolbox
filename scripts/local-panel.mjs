import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {once} from 'node:events';
import {build} from 'esbuild';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {threadKey} from '../plugins/codex-toolbox/server/usage.mjs';

// Optional read-only local view for a Codex window that has not reloaded the plugin yet.
export async function startPanel({home,threadId}) {
  const host='127.0.0.1';
  const key=randomBytes(32).toString('base64url');
  const client=new Client({name:'toolbox-local-view',version:'1.0.0'});
  const bundle=await build({entryPoints:[fileURLToPath(new URL('local-host.js',import.meta.url))],
    format:'esm',bundle:true,platform:'browser',minify:true,write:false});
  const transport=new StdioClientTransport({command:process.execPath,
    args:[fileURLToPath(new URL('../plugins/codex-toolbox/dist/main.mjs',import.meta.url))],
    env:{HOME:homedir(),CODEX_HOME:home}});
  await client.connect(transport);
  const {resources}=await client.listResources();
  const {contents}=await client.readResource({uri:resources[0].uri});
  const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><title>Codex Toolbox · Chat usage</title><style>body{margin:0}iframe{display:block;width:100%;height:100dvh;border:0}</style></head><body><iframe title="Chat usage"></iframe><script type="module" src="/host.js"></script></body></html>';
  const server=createServer(async(req,res)=>{
    const respond=(status,body='',type='text/plain')=>{
      res.writeHead(status,{
        'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
        'Cross-Origin-Resource-Policy':'same-origin',
        'Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; frame-src 'self'; frame-ancestors "+(req.url==='/panel'?"'self'":"'none'")+"; connect-src 'self'; base-uri 'none'; form-action 'none'"
      });
      res.end(body);
    };
    if(req.headers.host!==address) return respond(403);
    if(req.method==='GET') {
      if(req.url==='/') return respond(200,html,'text/html');
      if(req.url==='/host.js') return respond(200,bundle.outputFiles[0].text,'application/javascript');
      if(req.url==='/panel') return respond(200,contents[0].text,'text/html');
      return respond(404);
    }
    if(req.method!=='POST' || req.url!=='/tool' || req.headers.origin!==origin ||
       req.headers.authorization!=='Bearer '+key || req.headers['content-type']!=='application/json') return respond(403);
    try {
      let raw='';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        raw+=chunk;
        if(raw.length>1024) return respond(413);
      }
      const {name,args}=JSON.parse(raw);
      if (name!=='toolbox_state') return respond(400);
      const data=await client.callTool({name,arguments:args,_meta:threadId?{threadId}:{}});
      respond(200,JSON.stringify(data),'application/json');
    } catch {respond(400)}
  });
  server.listen(0,host);
  try {await once(server,'listening')} catch(e) {await client.close();throw e}
  const address=host+':'+server.address().port;
  const origin='http://'+address;
  const stop=async()=>{server.close();server.closeAllConnections();await client.close()};
  return {url:origin+'/#'+key,stop};
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const panel=await startPanel({home:process.env.CODEX_HOME||resolve(homedir(),'.codex'),
    threadId:threadKey(process.env.CODEX_THREAD_ID)});
  console.log(panel.url);
  for (const event of ['SIGINT','SIGTERM','SIGHUP']) process.once(event,panel.stop);
}
