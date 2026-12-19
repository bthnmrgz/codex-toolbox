import {closeSync,constants,openSync} from 'node:fs';
import {resolveFile,threadKey} from '../plugins/codex-usage/server/usage.mjs';
import {matchesScope,scanRollout} from './history.mjs';
import {estimateCredits,standardRate} from './credits.mjs';

const validID=id=>typeof id==='string' && id.length>0 && id.length<256;
const count=n=>Number.isSafeInteger(n) && n>=0;
const maxCalls=50000;

// Never return command lines, tool output, hidden instructions or response IDs.
// Only an explicit user item can supply a short turn caption.
function caption(item) {
  const text=Array.isArray(item.content) && item.content.find(c=>c?.type==='text')?.text;
  if (typeof text!=='string') return '';
  const clean=text.trim().replace(/^# (?:Files mentioned by the user|Response annotations):[\s\S]*?\n##? My request:\s*/i,'').trim();
  if (!/^\p{L}/u.test(clean) || /[<>{}@=\\\/]|\d{5}|[\w-]{25}|password|parola|şifre|secret|credential|api[ _-]?key|bearer|authorization|private key|access[ _-]?token/iu.test(clean)) return '';
  const line=clean.split('\n',1)[0].replace(/\s+/gu,' ').trim();
  return line.length<=72 ? line : line.slice(0,70).trimEnd()+'…';
}

// Keep source filenames only for reads, and allowlisted program names for
// commands. Never forward an argument, a path, a search query or command text.
function commandLabels(item) {
  const labels=new Set();
  if (!Array.isArray(item?.parsed_cmd)) return labels;
  for (const p of item.parsed_cmd) {
    if (p?.type==='read' && typeof p.name==='string' &&
        /^[\w-][\w.-]{0,48}\.(?:swift|m?js|jsx|tsx?|css|html|md|go|rs|py|java|kt|cpp|h|rb|sql|vue|c|php|sh)$/i.test(p.name)) {
      labels.add(p.name);
    } else if (typeof p?.cmd==='string') {
      const name=/^(git (?:status|diff|log|show)|npm (?:test|run build)|node --test|xcrun|swiftc?|git|npm|node|rg|ls|cat|find|grep|sed|head|tail|wc|python3?|gh|pwd|pytest|xcodebuild)(?:\s|$)/.exec(p.cmd.trim());
      if (name) labels.add(name[1]);
    }
  }
  return labels;
}

function commandKind(item) {
  const parts=Array.isArray(item.parsed_cmd)?item.parsed_cmd:[];
  if (parts.length && parts.every(x=>['read','list_files','search'].includes(x?.type))) {
    return parts.every(x=>x.type==='read')?'read':'search';
  }
  if (parts.some(p=>typeof p?.cmd==='string' &&
      /^(?:npm (?:run )?test|node --test|swift test|pytest|xcodebuild|swiftc|npm run build)\b/.test(p.cmd.trim()))) return 'test';
  return 'command';
}

function itemKind(item) {
  switch(item?.type) {
    case 'UserMessage': return 'message';
    case 'CommandExecution': return commandKind(item);
    case 'FileChange': return 'edit';
    case 'ImageView': return 'image';
    case 'McpToolCall': return 'plugin';
    case 'WebSearch': return 'web';
    case 'ContextCompaction': return 'context';
    case 'SubAgentActivity': return 'agent';
    default: return null;
  }
}

function state() {
  return {seen:new Set(),calls:[],titles:new Map(),preceding:new Set(),details:new Set(),current:null,end:0,reported:0,pending:null};
}

function record(s,p,timestamp) {
  const input=p.usage?.input_tokens,cache=p.usage?.cached_input_tokens;
  const end=p.thread_token_usage?.input_tokens;
  if (!validID(p.turn_id) || !validID(p.response_id) || s.seen.has(p.response_id) ||
      !count(input) || !input || !count(end) || end-input<s.end) return;
  if (s.seen.size>=maxCalls) throw new RangeError();
  s.seen.add(p.response_id);
  // A tool invocation belongs to the model's OUTPUT. Classify the next request
  // only by the results that arrived before it, once even for parallel tools.
  const kinds=s.preceding;
  if (kinds.size>1) kinds.delete('tool');
  const kind=kinds.size>1?'mixed':kinds.values().next().value??'continue';
  const cached=count(cache)&&cache<=input?cache:null;
  const at=Date.parse(timestamp);
  const detail=s.details.size===1 && kinds.size===1 ? s.details.values().next().value : undefined;
  s.pending={turn:p.turn_id,model:standardRate(p.model)?p.model:null,output:p.usage.output_tokens,
    writes:p.usage.cache_write_input_tokens,
    usage:{input,cached,kind,detail,at:Number.isFinite(at)?at/1000:0}};
  s.details.clear();
  s.end=end;
  kinds.clear();
}

// thread_token_usage also includes internal compaction calls. Only pair an
// individual request with the matching counter increment visible to the user.
function confirm(s,info) {
  const end=info?.total_token_usage?.input_tokens;
  const input=info?.last_token_usage?.input_tokens;
  if (!count(end) || !count(input) || end<=s.reported) return;
  if (s.pending?.usage.input===input && end-s.reported>=input) {
    const last=info.last_token_usage;
    // An input-only match can still be used for the activity tree, but not
    // for pricing a different cache/output mix at this request's model rate.
    const priced=last.cached_input_tokens===s.pending.usage.cached && last.output_tokens===s.pending.output;
    const recorded=s.pending.writes, confirmed=last.cache_write_input_tokens;
    const writes=recorded===undefined ? confirmed :
      (confirmed===undefined || recorded===confirmed ? recorded:null);
    s.calls.push({...s.pending,end,model:priced?s.pending.model:null,writes});
  }
  s.pending=null;
  s.reported=end;
}

function collect(records,id,s) {
  for (const line of records) {
    if (!line.includes('"token_usage_record"') && !line.includes('"token_count"') && !line.includes('"item_completed"') &&
        !line.includes('"task_started"') && !line.includes('"compacted"') &&
        !line.includes('_call_output"')) continue;
    let e;
    try {e=JSON.parse(line.toString())} catch {continue}
    const p=e?.payload;
    if (!p || (p.thread_id!=null && p.thread_id!==id)) continue;
    if (e.type==='token_usage_record' && p.thread_id===id) {
      record(s,p,e.timestamp);
    } else if (e.type==='event_msg' && p.type==='token_count') {
      confirm(s,p.info);
    } else if (e.type==='event_msg' && p.type==='task_started') {
      s.current=p.turn_id;
      s.preceding.clear();
      s.details.clear();
    } else if (e.type==='event_msg' && p.type==='item_completed') {
      const turn=p.turn_id??s.current;
      const kind=itemKind(p.item);
      if (!kind) continue;
      if (kind==='message' && validID(turn) && !s.titles.has(turn) && s.titles.size<maxCalls) {
        s.titles.set(turn,caption(p.item));
      }
      if (p.item.type==='CommandExecution') for (const label of commandLabels(p.item)) s.details.add(label);
      s.preceding.add(kind);
    } else if (e.type==='response_item' && ['function_call_output','custom_tool_call_output'].includes(p.type)) {
      s.preceding.add('tool');
    } else if (e.type==='compacted') s.preceding.add('context');
  }
  return s;
}

function summarize(s,usage) {
  const total=usage.total.input, turns=new Map();
  let mapped=0,cached=0,unknown=0;
  for (const {turn,end,usage:call} of s.calls) {
    // A completed response can precede the matching token_count event.
    if (end>total) break;
    if (!turns.has(turn)) turns.set(turn,{order:turns.size+1,label:s.titles.get(turn)??'',calls:[]});
    turns.get(turn).calls.push(call);
    mapped+=call.input;
    if (call.cached==null) unknown+=call.input;
    else cached+=call.cached;
  }
  if (!mapped || mapped>total) return null;
  const unmapped=total-mapped;
  const difference=usage.total.cached==null?null:usage.total.cached-cached;
  if (difference!=null && (difference<0 || difference>unmapped+unknown)) return null;
  return {turns:[...turns.values()],unmapped,credits:estimateCredits(s.calls,usage.total)};
}

// One in-memory checkpoint for the inspected chat. The toolbar never scans
// these events. Subsequent refreshes of an open panel read only appended bytes.
export function inputBreakdownReader(home) {
  let last;
  const buffer=Buffer.allocUnsafe(1024*1024+1);
  return (threadId,usage,scope)=>{
    const id=threadKey(threadId);
    if (!id || !count(usage?.total?.input) || !usage.total.input) return null;
    let fd;
    try {
      const path=resolveFile(home,id);
      if (!path) return null;
      fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
      const old=last?.id===id && last.scope===scope?last:null;
      let data=old?.data;
      const delta=scanRollout(fd,old?.file,buffer,{bytesRead:0},
        e=>e?.type==='session_meta' && threadKey(e.payload?.id)===id && e.payload.agent_path==null && matchesScope(e.payload,scope),
        (records,resumed)=>{
          data=collect(records,id,resumed?data:state());
          return {};
        });
      if (!delta) {last=null;return null}
      last={id,scope,file:delta.file,data};
      return summarize(data,usage);
    } catch {last=null;return null}
    finally {if(fd!=null) closeSync(fd)}
  };
}
