import {comparePlans} from './compare.mjs';
import {fstatSync,readSync} from 'node:fs';
import {standardRate,weight} from './credits.mjs';
import {periodUsageFiles,recentUsageFiles} from './history.mjs';

const week=7*24*60;
const maxTail=512*1024;

export function weeklySample(event) {
  const {timestamp,type,payload}=event??{};
  if (type!=='event_msg' || payload?.type!=='token_count') return null;
  const limits=payload.rate_limits;
  if (limits?.limit_id!=='codex' || typeof timestamp!=='string') return null;
  const at=Date.parse(timestamp);
  if (!Number.isFinite(at)) return null;
  // On some plans the weekly window is primary, on others secondary.
  // A newer explicit limit without a usable week supersedes older plans.
  const window=[limits.primary,limits.secondary].find(w=>w?.window_minutes===week);
  const usedPercent=window?.used_percent,resetsAt=window?.resets_at;
  const measuredAt=Math.floor(at/1000);
  if (!Number.isFinite(usedPercent) || usedPercent<0 || usedPercent>100 ||
      !Number.isSafeInteger(resetsAt) || resetsAt<=measuredAt || resetsAt-measuredAt>week*60+60) {
    return {at,quota:null};
  }
  const plan=typeof limits.plan_type==='string' && /^[a-z0-9_-]{1,32}$/i.test(limits.plan_type)
    ? limits.plan_type.toLowerCase() : null;
  return {at,quota:{usedPercent,resetsAt,measuredAt,plan}};
}

function headerMatches(fd,size,valid) {
  const limit=Math.min(size,1024*1024);
  for (let length=Math.min(limit,65536); length>0; length=Math.min(length*2,limit)) {
    const bytes=Buffer.allocUnsafe(length);
    if (readSync(fd,bytes,0,length,0)!==length) return false;
    const end=bytes.indexOf(10);
    if (end>=0) {
      try {return valid(JSON.parse(bytes.toString('utf8',0,end)))} catch {return false}
    }
    if (length===limit) break;
  }
  return false;
}

function metric(line,end) {
  if (line.length>=65536 || !line.includes('"rate_limits"') || !line.includes('"token_count"')) return null;
  try {
    const event=JSON.parse(line.toString());
    const sample=weeklySample(event);
    if (sample) return {...sample,info:event.payload.info,end};
  } catch { /* Ignore incomplete or unrelated records. */ }
  return null;
}

function latest(fd,size,budget=maxTail) {
  // Overlap at the newline so even a record split across blocks is complete.
  const lower=Math.max(0,size-budget);
  let end=size;
  while (end>lower) {
    const start=Math.max(lower,end-(end===size?128*1024:256*1024));
    const block=Buffer.allocUnsafe(end-start);
    if (readSync(fd,block,0,block.length,start)!==block.length) return null;
    let lf=block.lastIndexOf(10);
    while (lf>0) {
      const lineStart=block.lastIndexOf(10,lf-1)+1;
      if (!lineStart && start>0) break;
      const sample=metric(block.subarray(lineStart,lf),start+lf+1);
      if (sample) return sample;
      lf=lineStart-1;
    }
    if (start===lower) break;
    // A single oversized line spanning a block can't be a metric.
    end=Math.min(start+lf+1,start+65536);
  }
  return null;
}

export function weeklyReader(home) {
  const cache=new Map();
  return function weekly(threadId,now=Date.now()) {
    if (!threadId) return null;
    try {
      const samples=recentUsageFiles(home,threadId,(fd,scope,id,valid)=>{
        const stat=fstatSync(fd);
        const identity=[scope,stat.dev,stat.ino,stat.birthtimeMs].join('/');
        const old=cache.get(id);
        const same=old?.identity===identity;
        if (same && old.size===stat.size && old.mtime===stat.mtimeMs) return old.sample;
        if (!headerMatches(fd,stat.size,valid)) {cache.delete(id);return null}
        // A large attachment can push the last sample out of the bounded
        // tail. Keep the prior reading only for growth of this verified file.
        const appended=same && stat.size>old.size && stat.size>maxTail;
        const sample=latest(fd,stat.size) ?? (appended ? old.sample : null);
        if (cache.size>=8 && !old) cache.delete(cache.keys().next().value);
        cache.set(id,{identity,size:stat.size,mtime:stat.mtimeMs,sample});
        return sample;
      });
      const newest=samples.filter(sample=>sample && sample.at<=now+60000)
        .sort((a,b)=>b.at-a.at)[0]?.quota;
      return newest && newest.resetsAt*1000>now ? newest : null;
    } catch {return null}
  };
}

// Server reset timestamps sometimes drift by a second between observations.
function sameWeek(a,b) {
  return !!a && !!b && a.plan===b.plan && Math.abs(a.resetsAt-b.resetsAt)<=10;
}

// Locate the first snapshot of this plan/window in a long-lived chat.
// Searching by byte position avoids replaying months of messages on startup.
function firstOfWeek(fd,last) {
  // A large attachment may precede even the first count. Keep the search
  // bounded and allow a full metric of overlap at the edge of each probe.
  const maxProbeGap=32*1024*1024;
  let low=0,first=last,previous=null;
  while (first.end-low>128*1024) {
    const mid=Math.floor((low+first.end)/2);
    const sample=latest(fd,mid,Math.min(mid-low,maxProbeGap)+65536);
    if (!sample && mid-low>maxProbeGap) return null;
    if (sample && sameWeek(sample.quota,last.quota)) first=sample;
    else {
      low=mid;
      if (sample?.quota) previous=sample;
    }
  }
  // A final forward pass handles records straddling the search boundary.
  const offset=Math.max(0,low-65536);
  const block=Buffer.allocUnsafe(first.end-offset);
  if (readSync(fd,block,0,block.length,offset)!==block.length) return null;
  for (let i=offset?block.indexOf(10)+1:0;i<block.length;) {
    const end=block.indexOf(10,i);
    if (end<0) break;
    const sample=metric(block.subarray(i,end),offset+end+1);
    if (sample && sameWeek(sample.quota,last.quota)) {
      if (sample.end>low) return {first:sample,previous};
    } else if (sample?.quota) previous=sample;
    i=end+1;
  }
  return null;
}

function contribution(first,last,model,previous) {
  const rate=standardRate(model);
  const end=weight(last.info?.total_token_usage,rate);
  const initial=weight(first.info?.total_token_usage,rate);
  const call=weight(first.info?.last_token_usage,rate);
  if (end==null || initial==null || call==null || initial<call || end<initial) return null;
  // The initial cumulative total may include a previous plan or week. Count
  // only its last call plus subsequent growth, not every cumulative snapshot.
  if (weight(previous?.info?.total_token_usage,rate)===initial) return end-initial;
  return end-initial+call;
}

export function chatShareReader(home) {
  const account=weeklyReader(home);
  let cache=new Map();
  return function share(active,selected,now=Date.now()) {
    if (!active || !selected) return null;
    const period=account(active,now);
    if (!period?.plan) return null;
    const next=new Map();
    try {
      const since=period.resetsAt-week*60-60;
      let cutoff=since*1000;
      const entries=periodUsageFiles(home,active,since,(row,scope,open)=>{
        const {id,model,stamp}=row;
        const modified=stamp<1e12?stamp*1000:stamp;
        // A recent plan change can start a different window midweek.
        // An older, incompatible account sample bounds the search.
        if (modified+60000<cutoff && id!==selected && id!==active) return null;
        const key=scope+'/'+id;
        const old=cache.get(key);
        // Recheck the visible and most recently active files even before
        // SQLite catches up. Cold rows need no file I/O on a normal refresh.
        if (old && id!==selected && id!==active && stamp===old.stamp &&
            row.rollout_path===old.path && model===old.model && sameWeek(period,old.period) &&
            modified<now-30000) {
          cutoff=Math.max(cutoff,old.boundary?.previous?.at??0);
          next.set(key,old);
          return old.entry;
        }
        const saved=open((fd,valid)=>{
          const stat=fstatSync(fd);
          const identity=[stat.dev,stat.ino,stat.birthtimeMs].join('/');
          const same=old?.identity===identity && sameWeek(old.period,period) && old.model===model;
          if (same && stat.size===old.size && stat.mtimeMs===old.mtime) return old;
          if (!headerMatches(fd,stat.size,valid)) return null;
          const grew=same && stat.size>old.size;
          const last=latest(fd,stat.size) ?? (grew && stat.size>maxTail ? old.last:null);
          let boundary=null,entry=null;
          if (sameWeek(last?.quota,period) && last.at<=now+60000) {
            boundary=(grew && old.boundary) || firstOfWeek(fd,last);
            if (!boundary) throw new Error('Incomplete window');
            const {first,previous}=boundary;
            entry={id,model,first,last,weight:contribution(first,last,model,previous)};
          }
          return {identity,stamp,path:row.rollout_path,model,period,size:stat.size,mtime:stat.mtimeMs,boundary,last,entry};
        });
        if (saved) {
          next.set(key,saved);
          cutoff=Math.max(cutoff,saved.boundary?.previous?.at??0);
        }
        return saved?.entry;
      }).filter(Boolean);
      cache=next;
      const chat=entries.find(e=>e.id===selected);
      if (!chat?.weight) return null;
      let start=chat.first,finish=chat.last,total=0;
      for (const e of entries) {
        if (e.first.at<start.at) start=e.first;
        if (e.last.at>finish.at) finish=e.last;
        if (e.weight==null && e.last.info?.total_token_usage) return null;
        total+=e.weight??0;
      }
      const {plan,resetsAt,measuredAt,usedPercent}=finish.quota;
      const growth=usedPercent-start.quota.usedPercent;
      if (growth<=0 || finish.at<=start.at || resetsAt*1000<=now) return null;
      const chatPercent=growth*(chat.weight/total);
      return {chatPercent,plan,resetsAt,measuredAt,comparison:comparePlans(plan,chat.model,chatPercent)};
    } catch {return null}
  };
}
