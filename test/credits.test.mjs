import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {rollout} from './fixtures.mjs';
import {usageReader} from '../plugins/codex-toolbox/server/usage.mjs';
import {inputBreakdownReader} from '../macos/input-breakdown.mjs';

const id='01a12345-6789-7abc-9abc-111111111111';
const other='01a12345-6789-7abc-9abc-222222222222';
const astra='gpt-6.3-astra',sol='gpt-6.2-sol';
const line=(type,payload)=>JSON.stringify({type,payload,timestamp:'2026-12-15T12:16:02Z'})+'\n';
const count=(input,cached,output)=>({input_tokens:input,cached_input_tokens:cached,output_tokens:output});
const call=(n,model,usage,total=usage,thread=id)=>line('token_usage_record',{
  thread_id:thread,turn_id:'turn-'+n,response_id:'response-'+n,model,usage,thread_token_usage:total
});
const snapshot=(last,total=last)=>line('event_msg',{
  type:'token_count',info:{last_token_usage:last,total_token_usage:total}
});

function fixture(t) {
  const home=mkdtempSync(join(tmpdir(),'toolbox-credits-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const path=rollout(home,id),totals=usageReader(home),read=inputBreakdownReader(home);
  return {home,append:data=>appendFileSync(path,data),detail:(thread=id)=>read(thread,totals(thread))};
}

function check(credits,models,uncached,cached,output) {
  assert.ok(credits);
  assert.deepEqual(credits.models.toSorted(),models.toSorted());
  for (const [key,value] of Object.entries({uncached,cached,output,total:uncached+cached+output})) {
    assert.ok(Number.isFinite(credits[key]) && Math.abs(credits[key]-value)<1e-10,
      `${key}: expected ${value}, got ${credits[key]}`);
  }
}

test('credits exclude cached tokens from regular input and include reasoning only once in output',t=>{
  const {append,detail}=fixture(t);
  const usage={...count(120000,100000,1000),reasoning_output_tokens:600,cache_write_input_tokens:3000};
  append(call(1,astra,usage)+snapshot(usage));
  const {credits}=detail();
  check(credits,[astra],4,1,1);
  assert.deepEqual(credits.rates,[200,10,1000]);
});

test('each model is priced separately, only once a completed counter confirms its usage',t=>{
  const {append,detail}=fixture(t);
  const a=count(100000,90000,1000),b=count(20000,10000,600),ab=count(120000,100000,1600);
  append(call(1,astra,a)+snapshot(a));
  check(detail().credits,[astra],2,0.9,1);
  append(call(2,sol,b,ab)+snapshot(b,ab).slice(0,-1));
  check(detail().credits,[astra],2,0.9,1);
  append('\n');
  const {credits}=detail();
  check(credits,[astra,sol],2.5,0.925,1.15);
  assert.equal(credits.rates,null);
  const c=count(1,1,0),abc=count(120001,100001,1600);
  append(call(3,sol,c,abc)+snapshot(c,abc));
  check(detail().credits,[astra,sol],2.5,0.9250025,1.15);
});

test('compaction and repeated records preserve the estimate until the next confirmed request',t=>{
  const {append,detail}=fixture(t);
  const a=count(10000,5000,100),one=call(1,astra,a)+snapshot(a);
  append(one+one+call(2,sol,count(6000,5000,200),count(16000,10000,300))+
    line('compacted',{})+snapshot(count(0,0,0),a));
  check(detail().credits,[astra],1,0.05,0.1);
  const b=count(2000,0,300),ab=count(12000,5000,400);
  append(call(3,astra,b,count(18000,10000,600))+snapshot(b,ab)+snapshot(b,ab));
  check(detail().credits,[astra],1.4,0.05,0.4);
});

test('switching chats never reuses another model or another estimate, even with identical counts',t=>{
  const {home,append,detail}=fixture(t);
  const a=count(10000,8000,100);
  append(call(1,sol,a,a,other)+call(1,astra,a)+snapshot(a));
  appendFileSync(rollout(home,other),call(1,sol,a,a,other)+snapshot(a));
  check(detail().credits,[astra],0.4,0.08,0.1);
  check(detail(other).credits,[sol],0.1,0.02,0.025);
  check(detail().credits,[astra],0.4,0.08,0.1);
});

test('an unpriced request suppresses the whole estimate without hiding the input breakdown',t=>{
  const {append,detail}=fixture(t);
  const a=count(100,90,10),b=count(50,20,5),ab=count(150,110,15);
  append(call(1,astra,a)+snapshot(a));
  assert.ok(detail().credits);
  append(call(2,'unknown-model',b,ab)+snapshot(b,ab));
  const result=detail();
  assert.equal(result.unmapped,0);
  assert.equal(result.credits,null);
});

test('matching chat totals cannot hide mismatched outputs billed at different model rates',t=>{
  const {append,detail}=fixture(t);
  const a=count(100,50,10),b=count(200,90,80),ab=count(300,140,90);
  append(call(1,astra,a)+snapshot(count(100,50,80))+
    call(2,sol,b,ab)+snapshot(count(200,90,10),ab));
  const result=detail();
  assert.equal(result.unmapped,0);
  assert.equal(result.credits,null);
});

test('missing counts, missing model and incomplete history do not turn into an estimate',t=>{
  const a=count(1000,400,30);
  for (const [model,usage,total=usage] of [
    [undefined,a],[astra,count(1000,undefined,30)],[astra,count(1000,400,undefined)],
    [astra,a,count(1500,800,45)],[astra,a,count(1000,400,35)]
  ]) {
    const {append,detail}=fixture(t);
    append(call(1,model,usage,total)+snapshot(usage,total));
    assert.equal(detail().credits,null);
  }
});
