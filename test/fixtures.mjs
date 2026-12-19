import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';

export function record(value,id='unused') {
  const counters = {input_tokens:value,cached_input_tokens:Math.floor(value/2),output_tokens:123};
  return JSON.stringify({timestamp:'2026-12-15T12:16:02Z',type:'event_msg',payload:{type:'token_count',
    info:{last_token_usage:counters,total_token_usage:{...counters,input_tokens:value*12},
      model_context_window:256000}}})+'\n';
}

export function rollout(home,id,value) {
  const stamp = new Date(parseInt(id.replaceAll('-','').slice(0,12),16)).toISOString().slice(0,10);
  const dir=join(home,'sessions',...stamp.split('-'));
  mkdirSync(dir,{recursive:true});
  const path=join(dir,'rollout-'+stamp+'T12-00-00-'+id+'.jsonl');
  writeFileSync(path,JSON.stringify({type:'session_meta',payload:{account_scoped:true,session_id:'test',id}})+'\n');
  if (value!=null) appendFileSync(path,record(value));
  return path;
}
