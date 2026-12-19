import {closeSync,constants,openSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {basename,isAbsolute,normalize,resolve} from 'node:path';
import {countTokens} from 'gpt-tokenizer/encoding/o200k_base';
import {resolveFile,threadKey} from '../plugins/codex-toolbox/server/usage.mjs';
import {matchesScope,scanRollout} from './history.mjs';

const literal={disallowedSpecial:new Set()};
const key=text=>createHash('sha256').update(text).digest('hex').slice(0,20);
const maxRecord=4*1024*1024;
const maxCommands=50000;

// Tokenize the original logged text locally. Never re-run a command or
// re-open today's file, which may no longer contain the same lines.
function tokens(text,cache) {
  if (typeof text!=='string') return null;
  if (!text) return 0;
  const hash=key(text);
  const old=cache.get(hash);
  if (old!==undefined) return old;
  const n=countTokens(text,literal);
  if (cache.size>=4096) cache.delete(cache.keys().next().value);
  cache.set(hash,n);
  return n;
}

function shellText(command) {
  if (typeof command==='string') return command;
  if (!Array.isArray(command) || !command.length || !command.every(part=>typeof part==='string')) return null;
  if (/^(?:ba|z|fi|da)?sh$/.test(basename(command[0]))) {
    const option=command.findIndex(part=>/^-[a-z]*c[a-z]*$/i.test(part));
    if (option>0 && option+1<command.length) return command[option+1];
  }
  return command.join(' ');
}

// The panel receives a short program label, never the shell's raw arguments.
function program(text) {
  const match=/^(?:\/(?:usr\/(?:local\/)?bin|bin|opt\/homebrew\/bin)\/)?(git (?:status|diff|show|log|add|push|commit|checkout|branch|switch|fetch|pull)|npm (?:test|run build|install)|node --test|swift test|cat|rg|grep|sed|head|tail|awk|nl|ls|find|git|gh|curl|node|npm|npx|pnpm|yarn|bun|deno|python3?|ruby|cargo|swiftc?|xcrun|xcodebuild|make|go|pytest|wc|cd|pwd|echo|printf|mkdir|cp|mv|rm|sort|du|sh|bash|zsh|open|codesign|date|which|ps|jq|diff|docker)(?:\s|$)/.exec(text.trim());
  return match?.[1]??'Shell command';
}

function readFile(part,cwd) {
  const path=part.path||part.name;
  if (typeof path!=='string' || !path.trim() || path.length>4096 || /[\0\r\n]/.test(path)) return null;
  const full=isAbsolute(path) ? normalize(path) : cwd ? resolve(cwd,path) : normalize(path);
  let name=basename(full);
  if (!name || name==='.' || name==='..') return null;
  if (name.length>140 || /[\p{Cc}\p{Cf}]|(?:bearer|password|api[_-]?key)=|:\/\//iu.test(path)) name='Hidden filename';
  return {key:key(full),name};
}

function summarize(item,at,cache) {
  const command=shellText(item.command);
  if (!command) return null;
  const cwd=typeof item.cwd==='string' && isAbsolute(item.cwd)?item.cwd:'';
  const failed=item.status!=='completed' || (item.exit_code!=null && item.exit_code!==0);
  const parsed=Array.isArray(item.parsed_cmd)?item.parsed_cmd:[];
  const files=[];
  if (!failed) {
    for (const part of parsed) {
      if (part?.type!=='read') continue;
      const file=readFile(part,cwd);
      if (file) files.push(file);
    }
  }
  const output=item.aggregated_output;
  const truncated=typeof output==='string' &&
    /(?:\b\d{1,12} (?:tokens|characters|lines) truncated|^warning: truncated output|^\[output truncated\])/im.test(output);
  // A single execution may read several files or run unrelated commands.
  // In that case no single file can claim the entire stdout/stderr stream.
  const attributed=files.length===parsed.length && files.length>0 &&
    files.every(file=>file.key===files[0].key) && !/[;|&\n]/.test(command);
  const labels=new Set(parsed.map(p=>typeof p?.cmd==='string'?program(p.cmd):program(command)));
  const label=labels.size>1?'Multiple commands':labels.values().next().value??program(command);
  const range=attributed && files.length===1 && label==='sed' && /\bsed\s+-n\s+['"]?(\d{1,8})(?:,(\d{1,8}))?p/.exec(command);
  return {at:at||0,label,failed,truncated,files,attributed,
    range:range ? range[1]+(range[2]?'–'+range[2]:'') : null,
    commandTokens:tokens(command,cache),outputTokens:tokens(output,cache)};
}

function fresh() {
  return {items:[],seen:new Set(),cache:new Map(),skipped:0};
}

function collect(records,id,s) {
  for (const line of records) {
    if (!line.includes('"CommandExecution"') || !line.includes('"item_completed"')) continue;
    let event;
    try {event=JSON.parse(line.toString())} catch {continue}
    const p=event?.payload,item=p?.item;
    if (event?.type!=='event_msg' || p?.type!=='item_completed' ||
        (p.thread_id!=null && p.thread_id!==id) || item?.type!=='CommandExecution') continue;
    if (typeof item.id!=='string'|| !item.id || item.id.length>256) {s.skipped++;continue}
    if (s.seen.has(item.id)) continue;
    if (s.seen.size>=maxCommands) {s.skipped++;continue}
    s.seen.add(item.id);
    const entry=summarize(item,Date.parse(event.timestamp)/1000,s.cache);
    if (entry) s.items.push(entry);
    else s.skipped++;
  }
  return s;
}

// Keep one in-memory cursor in the details helper. Only metadata and token
// counts survive the read. Closing the panel terminates the helper.
export function sourceUsageReader(home) {
  let last;
  const buffer=Buffer.allocUnsafe(1024*1024+1);
  return (threadId,scope)=>{
    const id=threadKey(threadId);
    if (!id) return null;
    let fd;
    try {
      const path=resolveFile(home,id);
      if (!path) return null;
      fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
      const old=last?.id===id && last.scope===scope?last:null;
      let data=old?.data;
      let oversized=0;
      const stats={bytesRead:0,onOversize(prefix) {
        if (prefix.includes('"event_msg"') && prefix.includes('"item_completed"') &&
            prefix.includes('"CommandExecution"')) oversized++;
      }};
      const scan=scanRollout(fd,old?.file,buffer,stats,
        e=>e?.type==='session_meta' && threadKey(e.payload?.id)===id && e.payload.agent_path==null && matchesScope(e.payload,scope),
        (records,resumed)=>{
          data=collect(records,id,resumed?data:fresh());
          return {};
        },maxRecord);
      if (!scan) {last=null;return null}
      data.skipped+=oversized;
      last={id,scope,file:scan.file,data};
      return {items:data.items.slice(),skipped:data.skipped};
    } catch {last=null;return null}
    finally {if(fd!=null) closeSync(fd)}
  };
}
