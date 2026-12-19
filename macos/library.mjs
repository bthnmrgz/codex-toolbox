import {createInterface} from 'node:readline';
import {DatabaseSync} from 'node:sqlite';
import {homedir} from 'node:os';
import {readFileSync,readdirSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {threadKey,usageReader} from '../plugins/codex-toolbox/server/usage.mjs';
import {usageQuestion} from './explain.mjs';
import {inputBreakdownReader} from './input-breakdown.mjs';
import {historyScope} from './history.mjs';
import {chatShareReader} from './weekly.mjs';

// The desktop app stores one navigation route per profile. Read the owner and
// only its route from a single snapshot. Other profiles may retain older chats.
function desktopSetting(home,key) {
  let db;
  try {
    db=new DatabaseSync(join(home,'.codex-global-state.sqlite'),{readOnly:true});
    // A file notification may arrive while the navigation transaction commits.
    db.exec('PRAGMA busy_timeout=30');
    db.exec('BEGIN');
    const value=db.prepare('SELECT value FROM settings WHERE scope=? AND key=?');
    const owner=JSON.parse(value.get('global','electron-renderer-content-owner')?.value ?? 'null');
    if (typeof owner!=='string' || !/^[a-f0-9]{64}$/i.test(owner)) return null;
    const raw=value.get('electron-owner-atoms:'+owner,key)?.value;
    if (typeof raw!=='string' || raw.length>16384) return null;
    return JSON.parse(raw);
  } catch {
    // No usable local route, for instance during a profile switch or an update.
    return null;
  } finally {db?.close()}
}

export function activeThread(home) {
  const entry=desktopSetting(home,'desktop-last-route-v1');
  const route=typeof entry==='string'?entry:entry?.route;
  if (typeof route!=='string') return null;
  const path=route.split(/[?#]/,1)[0];
  return threadKey(/^\/local\/([^/]+)\/?$/.exec(path)?.[1]);
}

// Codex writes its appearance as simple scalar fields in [desktop] sections.
// Only forward recognized colors, UI font and scale, never the configuration.
export function readChrome(home) {
  const zoom=desktopSetting(home,'electron:window-zoom');
  const chrome={mode:'system',zoom:typeof zoom==='number' && zoom>=0.5 && zoom<=3 ? zoom : 1,light:{},dark:{}};
  let source;
  try {source=readFileSync(join(home,'config.toml'),'utf8')} catch {return chrome}
  let section='';
  for (const row of source.split(/\r?\n/)) {
    const line=row.trim();
    if (line.startsWith('[')) section=/^\[([.\w]+)\]\s*(?:#.*)?$/.exec(line)?.[1] ?? '';
    if (!section.startsWith('desktop')) continue;
    const match=/^(\w+)\s*=\s*(["'])([^"']{1,150})\2\s*(?:#.*)?$/.exec(line);
    if (!match) continue;
    const [,key,,value]=match;
    if (section==='desktop' && key==='appearanceTheme' && ['light','dark','system'].includes(value)) {
      chrome.mode=value;
      continue;
    }
    const theme=/^desktop\.appearance(Light|Dark)ChromeTheme(\.fonts)?$/.exec(section);
    if (!theme) continue;
    const palette=chrome[theme[1].toLowerCase()];
    if (theme[2]) {
      if (['ui','sans','interface'].includes(key)) palette.font=value;
    } else if (['surface','ink','accent'].includes(key) && /^#[\da-f]{6}$/i.test(value)) palette[key]=value;
  }
  return chrome;
}

// The most recent thread can be a background task. Never use it as a fallback.
function chats(home,{id,query=''}) {
  const key=threadKey(id);
  if (id!=null && !key) return [];
  const names=readdirSync(home).filter(n=>/^state_\d+\.sqlite$/.test(n))
    .sort((a,b)=>b.localeCompare(a,'en',{numeric:true}));
  for (const name of names) {
    let db;
    try {
      db=new DatabaseSync(join(home,name),{readOnly:true});
      const columns=new Set(db.prepare('PRAGMA table_info(threads)').all().map(row=>row.name));
      if (!columns.has('id') || !columns.has('archived')) continue;
      const label=columns.has('name') ? "substr(replace(replace(trim(name),char(10),' '),char(13),' '),1,100)" : 'NULL';
      const time=['recency_at_ms','updated_at_ms','updated_at','created_at'].filter(x=>columns.has(x));
      const order=time.map(x=>'NULLIF('+x+(x.endsWith('_ms')?'':'*1000')+',0)').concat('0');
      const sort=time.length?'coalesce('+order.join(',')+')':'0';
      const own=columns.has('agent_path') ? ' AND agent_path IS NULL':'';
      const rows=db.prepare('SELECT id,'+label+' AS name,'+sort+' AS updated FROM threads WHERE archived=0'+own+
        (key?' AND id=?':'')+' ORDER BY updated DESC,id DESC LIMIT '+(key?1:query?5000:80)).all(...(key?[key]:[]));
      const norm=s=>s.toLocaleLowerCase('tr-TR').normalize('NFD').replaceAll('ı','i').replace(/\p{Mark}/gu,'');
      const search=norm(String(query).slice(0,100).trim());
      return rows.filter(r=>threadKey(r.id)).map(r=>({id:r.id,name:r.name || 'Sohbet · '+r.id.slice(-6),updated:r.updated}))
        .filter(r=>!search || norm(r.name).includes(search)).slice(0,80);
    } catch { /* Do not substitute a different thread if the index is unavailable. */ }
    finally {db?.close()}
  }
  return [];
}

export function createDesktop(home) {
  const usage=usageReader(home);
  const readShare=chatShareReader(home);
  let inputReader,sourceReader;
  async function sourceUsage(request) {
    const id=threadKey(request.thread),route=activeThread(home);
    if (!id || !route || (request.follow!==false && route!==id)) return {sources:null};
    const scope=historyScope(home,route);
    if (!scope || (route!==id && historyScope(home,id)!==scope)) return {sources:null};
    // Load the vocabulary only when the user actually opens a file, command or output tab.
    sourceReader??=(await import('./source-usage.mjs')).sourceUsageReader(home);
    const sources=sourceReader(id,scope);
    if (route!==activeThread(home) || historyScope(home,id)!==scope) return {sources:null};
    return {sources};
  }
  function run(request) {
    if (request.op==='sourceUsage') return sourceUsage(request);
    if (request.op==='inputBreakdown') {
      const id=threadKey(request.thread),route=activeThread(home);
      if (!id || !route || (request.follow!==false && route!==id)) return {breakdown:null};
      const scope=historyScope(home,route);
      if (!scope || (id!==route && historyScope(home,id)!==scope)) return {breakdown:null};
      const counts=usage(id);
      if (!counts || counts.total.input!==request.expectedInput) return {breakdown:null};
      inputReader??=inputBreakdownReader(home);
      const breakdown=inputReader(id,counts,scope);
      if (route!==activeThread(home) || historyScope(home,id)!==scope) return {breakdown:null};
      return {breakdown, question:usageQuestion(counts,breakdown)};
    }
    if (request.op==='route') return {routeID:activeThread(home)};
    if (request.op==='chats') return {chats:chats(home,{query:request.query})};
    if (request.op!=='state') throw new Error('Bilinmeyen işlem');
    const follow=request.follow===true;
    const id=follow ? activeThread(home) : threadKey(request.thread);
    // Read usage only on a switch or normal refresh, not on every route probe.
    const probe=request.probe;
    if (follow && probe && id===threadKey(request.knownThread)) return {unchanged:true};
    const state=probe ? {} : {chrome:readChrome(home)};
    const chat=id ? chats(home,{id})[0] : null;
    const counts=chat ? usage(chat.id) : null;
    // The visible (or pinned) chat must belong to the active account.
    const active=follow ? id : activeThread(home);
    let weekly=chat && counts ? readShare(active,chat.id) : null;
    if (active!==activeThread(home)) {
      if (follow) return {retryRoute:true};
      weekly=null;
    }
    return {...state,chat:chat??null,usage:counts,weekly,...(follow?{routeID:id}:{})};
  }
  // Database and file handles are scoped to each read.
  return {run,close(){inputReader=sourceReader=undefined}};
}

// The native app owns both ends of this pipe. No port or URL is needed.
if (process.argv[1] && realpathSync(process.argv[1])===fileURLToPath(import.meta.url)) {
  const desktop=createDesktop(resolve(process.env.CODEX_HOME || join(homedir(),'.codex')));
  const lines=createInterface({input:process.stdin,crlfDelay:Infinity,terminal:false});
  try {
    for await(const line of lines) {
      try {
        const input=JSON.parse(line);
        const response=await desktop.run(input);
        process.stdout.write(JSON.stringify(response)+'\n');
      } catch {
        process.stdout.write('{"error":"Kullanım bilgileri okunamadı."}\n');
      }
    }
  } finally {desktop.close()}
}
