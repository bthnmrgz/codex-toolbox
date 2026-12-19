import {createHash} from 'node:crypto';
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync,readdirSync,realpathSync} from 'node:fs';
import {basename,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {threadKey} from '../plugins/codex-toolbox/server/usage.mjs';

const maxEvent=128*1024;
const maxHeader=1024*1024;
// Prefer the time index for the small recent-files query. A source-only
// index forces SQLite to sort the whole desktop history on every refresh.
const human="likely(source='vscode') AND thread_source='user' AND agent_path IS NULL";
const scoped=human+' AND creator_user_id=? AND creator_account_id=?';

// Pin the scan to the owner of the selected chat. Never guess by recency or
// look in an older index if the current one has no verifiable account.
function withOwner(home,threadId,action) {
  const id=threadKey(threadId);
  const index=readdirSync(home).filter(n=>/^state_\d+\.sqlite$/.test(n))
    .sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))[0];
  if (!id || !index || !lstatSync(join(home,index)).isFile()) throw new Error();
  const db=new DatabaseSync(join(home,index),{readOnly:true});
  try {
    db.exec('PRAGMA busy_timeout=100; BEGIN');
    const owners=db.prepare(`SELECT creator_user_id,creator_account_id,(${human}) AS valid
      FROM threads WHERE id=? LIMIT 2`).all(id);
    if (owners.length!==1 || !owners[0].valid) throw new Error();
    const pair=[owners[0].creator_user_id,owners[0].creator_account_id];
    if (!pair.every(value=>typeof value==='string' && value.trim())) throw new Error();
    return action(db,pair);
  } finally {db.close()}
}

const digest=value=>createHash('sha256').update(value).digest('hex');
const scopeOf=pair=>digest(JSON.stringify(pair));

export function matchesScope(meta,scope) {
  if (!scope || !meta || (meta.creator_user_id==null && meta.creator_account_id==null)) return true;
  return scopeOf([meta.creator_user_id,meta.creator_account_id])===scope;
}

export function historyScope(home,threadId) {
  try {
    return withOwner(home,threadId,(_,pair)=>scopeOf(pair));
  } catch {return null}
}

// Process complete JSONL lines in one reusable buffer. Ignore huge tool results
// and images, including lines spanning several reads, without decoding them.
function* lines(fd,file,buffer,stats,limitBytes) {
  let pending=null,skip=false,limit=file.offset ? limitBytes : maxHeader;
  for (let pos=file.offset;pos<file.size;) {
    const n=readSync(fd,buffer,0,Math.min(maxHeader,file.size-pos),pos);
    if (!n) throw new Error();
    stats.bytesRead+=n;
    const chunk=buffer.subarray(0,n);
    for (let start=0;start<n;) {
      const lf=chunk.indexOf(10,start);
      const end=lf<0 ? n : lf;
      if ((pending?.length??0)+end-start>limit) skip=true;
      if (skip && !file.offset) return;
      // Restart an interrupted JSONL record from its first byte next time.
      if (lf>=0) file.offset=pos+lf+1;
      if (!skip) {
        const part=chunk.subarray(start,end);
        const line=pending ? Buffer.concat([pending,part]) : part;
        if (lf<0) pending=Buffer.from(line);
        else yield line;
      } else if (lf>=0 && stats.onOversize) {
        stats.onOversize((pending ?? chunk.subarray(start,end)).subarray(0,2048));
      }
      if (lf<0) break;
      pending=null;
      skip=false;
      limit=limitBytes;
      start=end+1;
    }
    // Reuse the bytes we already read when the boundary fits in this block.
    if (file.offset>pos) {
      const start=Math.max(file.headerLength,file.offset-64);
      file.boundary=start>=pos ? digest(chunk.subarray(start-pos,file.offset-pos)) : undefined;
    }
    pos+=n;
  }
}

function validHeader(event,id,pair) {
  const meta=event?.payload;
  return event?.type==='session_meta' && threadKey(meta?.id)===id && meta.agent_path==null &&
    Object.entries({source:'vscode',thread_source:'user',creator_user_id:pair[0],creator_account_id:pair[1]})
      .every(([key,value])=>!(key in meta) || meta[key]===value);
}

function fingerprint(fd,buffer,start,length,stats) {
  if (readSync(fd,buffer,0,length,start)!==length) throw new Error();
  stats.bytesRead+=length;
  return digest(buffer.subarray(0,length));
}

// Check the verified session header and a small sample just before the
// checkpoint. An in-place rewrite can leave a longer file with the same inode.
function boundary(fd,file,buffer,stats) {
  const length=Math.min(64,file.offset-file.headerLength);
  return fingerprint(fd,buffer,file.offset-length,length,stats);
}

// Shared incremental reader. Both consumers verify the session identity before
// decoding any events. Only completed lines advance the checkpoint.
export function scanRollout(fd,old,buffer,stats,valid,consume,limitBytes=maxEvent) {
  const stat=fstatSync(fd,{bigint:true});
  if (!stat.isFile()) return null;
  const size=Number(stat.size);
  if (!Number.isSafeInteger(size)) throw new RangeError();
  const identity=[stat.dev,stat.ino,stat.birthtimeNs].join(':');
  const mtime=String(stat.mtimeNs);
  const file={identity,mtime,size,offset:0};
  if (old?.identity===identity && old.size<=size &&
      Number.isSafeInteger(old.headerLength) && old.headerLength>0 && old.headerLength<=buffer.length &&
      Number.isSafeInteger(old.offset) && old.offset>=old.headerLength && old.offset<=old.size) {
    if (size===old.size && mtime===old.mtime) return {file:old,resumed:true};
    if (size>old.size && fingerprint(fd,buffer,0,old.headerLength,stats)===old.header &&
        boundary(fd,old,buffer,stats)===old.boundary) {
      file.offset=old.offset;
      file.headerLength=old.headerLength;
      file.header=old.header;
      file.boundary=old.boundary;
    }
  }
  const resumed=file.offset>0;
  const records=lines(fd,file,buffer,stats,limitBytes);
  if (!resumed) {
    const header=records.next().value;
    if (!header) return null;
    let event;
    try {event=JSON.parse(header.toString())} catch {return null}
    if (!valid(event)) return null;
    file.headerLength=file.offset;
    file.header=createHash('sha256').update(header).update('\n').digest('hex');
  }
  if (!consume(records,resumed)) return null;
  file.boundary??=boundary(fd,file,buffer,stats);
  return {file,resumed};
}

// Accept only local regular files in the session trees.
function withRollout(home,root,{id,rollout_path:path},read) {
  if (typeof path!=='string' || !isAbsolute(path) || !basename(path).startsWith('rollout-') ||
      !path.endsWith('-'+id+'.jsonl')) return null;
  const local=[home,root].map(dir=>relative(dir,path)).find(p=>['sessions','archived_sessions'].includes(p.split(sep)[0]));
  if (!local) return null;
  const file=join(root,local);
  let fd;
  try {
    if (!lstatSync(file).isFile() || realpathSync(file)!==file) return null;
    fd=openSync(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    return read(fd);
  } catch (error) {
    if (error.code==='ENOENT' || error.code==='ELOOP' || error.code==='ENOTDIR') return null;
    throw error;
  } finally {if (fd!=null) closeSync(fd)}
}

// To find the latest weekly quota sample, check a few recent chats and the active chat.
export function recentUsageFiles(home,threadId,read) {
  return withOwner(home,threadId,(db,pair)=>{
    const columns=new Set(db.prepare('PRAGMA table_info(threads)').all().map(c=>c.name));
    const recent=['updated_at_ms','updated_at','recency_at_ms'].find(c=>columns.has(c))??'id';
    const rows=db.prepare(`SELECT id,rollout_path FROM threads WHERE ${scoped}
      ORDER BY ${recent} DESC LIMIT 4`).all(...pair);
    if (!rows.some(row=>row.id===threadId)) {
      rows.push(db.prepare(`SELECT id,rollout_path FROM threads WHERE id=? AND ${scoped}`).get(threadId,...pair));
    }
    db.exec('COMMIT');
    const root=realpathSync(home),scope=scopeOf(pair);
    return rows.filter(row=>threadKey(row?.id)).map(row=>
      withRollout(resolve(home),root,row,fd=>read(fd,scope,row.id,event=>validHeader(event,row.id,pair))));
  });
}

// Background work counts toward the weekly estimate but cannot set the active account.
export function periodUsageFiles(home,active,since,visit) {
  return withOwner(home,active,(db,pair)=>{
    const columns=new Set(db.prepare('PRAGMA table_info(threads)').all().map(c=>c.name));
    const time=columns.has('updated_at_ms')?'updated_at_ms':'updated_at';
    const rows=db.prepare(`SELECT id,rollout_path,model,thread_source,agent_path,${time} AS stamp
      FROM threads WHERE creator_user_id=? AND creator_account_id=? AND ${time}>=?
      AND ((source='vscode' AND thread_source IN ('user','agent_created_thread') AND agent_path IS NULL)
        OR thread_source='subagent') ORDER BY ${time} DESC LIMIT 1025`)
      .all(...pair,time.endsWith('_ms')?since*1000:since);
    db.exec('COMMIT');
    if (rows.length>1024) throw new RangeError();
    const root=realpathSync(home),scope=scopeOf(pair);
    return rows.filter(row=>threadKey(row.id)).map(row=>{
      const valid=event=>{
        const meta=event?.payload;
        if (event?.type!=='session_meta' || threadKey(meta?.id)!==row.id) return false;
        if (row.thread_source==='user') return validHeader(event,row.id,pair);
        return meta.thread_source===row.thread_source && meta.creator_user_id===pair[0] &&
          meta.creator_account_id===pair[1] && (row.thread_source==='subagent'
            ? meta.agent_path===row.agent_path && meta.source?.subagent!=null
            : meta.source==='vscode' && meta.agent_path==null);
      };
      return visit(row,scope,read=>withRollout(resolve(home),root,row,fd=>read(fd,valid)));
    });
  });
}
