import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {appendFileSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,join} from 'node:path';
import {countTokens} from 'gpt-tokenizer/encoding/o200k_base';
import {rollout} from './fixtures.mjs';
import {sourceUsageReader} from '../macos/source-usage.mjs';

const id='01a12345-6789-7abc-9abc-111111111111';
const other='01a12345-6789-7abc-9abc-222222222222';
const start=Date.parse('2026-12-15T12:16:02Z')/1000;
const line=(type,payload,n=0)=>JSON.stringify({timestamp:new Date((start+n)*1000).toISOString(),type,payload})+'\n';
const file=path=>({type:'read',name:basename(path),path,cmd:'cat '+path});
function execution(n,options={}) {
  return {type:'CommandExecution',id:'cmd-'+n,command:['/bin/zsh','-lc','cat src/app.js'],cwd:'/project',
    parsed_cmd:[file('src/app.js')],aggregated_output:'hello',status:'completed',exit_code:0,...options};
}
function command(n,options={},thread=id) {
  return line('event_msg',{type:'item_completed',thread_id:thread,turn_id:'turn-1',item:execution(n,options)},n);
}
function fixture(t) {
  const home=mkdtempSync(join(tmpdir(),'toolbox-sources-'));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const path=rollout(home,id);
  const read=sourceUsageReader(home);
  return {home,path,read,append:data=>appendFileSync(path,data),items:()=>read(id).items};
}

test('counts the shell command and its recorded output separately, without a shell wrapper or mirrored result',t=>{
  const {append,items}=fixture(t);
  const output='Hello, dünya!\n\n  const n = 42;\n';
  append(command(1,{aggregated_output:output})+
    line('response_item',{type:'custom_tool_call_output',call_id:'cmd-1',output})+
    line('response_item',{type:'function_call_output',call_id:'cmd-1',output}));
  const results=items();
  assert.equal(results.length,1);
  const [item]=results;
  assert.equal(item.at,start+1);
  assert.equal(item.commandTokens,countTokens('cat src/app.js'));
  assert.equal(item.outputTokens,countTokens(output));
  assert.equal(item.attributed,true);
  assert.equal(item.failed,false);
  assert.equal(item.truncated,false);
  assert.deepEqual(item.files.map(f=>f.name),['app.js']);
  assert.ok(item.files[0].key);
});

test('repeated reads count once per execution, normalized paths share a key and identical basenames stay distinct',t=>{
  const {append,items}=fixture(t);
  const again=command(2,{command:['/bin/zsh','-lc','cat ./src/app.js'],
    parsed_cmd:[file('./src/app.js')],aggregated_output:'changed contents'});
  append(command(1)+command(1)+again+command(3,{cwd:'/another-project'}));
  const all=items().toSorted((a,b)=>a.at-b.at);
  assert.equal(all.length,3);
  const keys=all.map(item=>item.files[0].key);
  assert.equal(keys[0],keys[1]);
  assert.notEqual(keys[0],keys[2]);
  const reads=all.filter(item=>item.attributed && item.files[0].key===keys[0]);
  assert.equal(reads.length,2);
  assert.equal(reads.reduce((total,item)=>total+item.outputTokens,0),countTokens('hello')+countTokens('changed contents'));
  append(again);
  assert.equal(items().length,3);
});

test('mixed or multi-file commands keep the output once without assigning it to every read',t=>{
  const {append,items}=fixture(t);
  append(command(1,{command:['/bin/zsh','-lc','cat src/app.js src/init.js'],
    parsed_cmd:[file('src/app.js'),file('src/init.js')],aggregated_output:'combined output'})+
    command(2,{command:['/bin/zsh','-lc','cat src/app.js && git status'],
      parsed_cmd:[file('src/app.js'),{type:'unknown',cmd:'git status'}],aggregated_output:'combined output'}));
  const rows=items().toSorted((a,b)=>a.at-b.at);
  assert.deepEqual(rows.map(item=>item.files.map(f=>f.name).sort()),[['app.js','init.js'],['app.js']]);
  for (const item of rows) {
    assert.equal(item.attributed,false);
    assert.equal(item.outputTokens,countTokens('combined output'));
  }
});

test('distinguishes an empty output from a missing record and keeps failed commands out of file reads',t=>{
  const {append,items}=fixture(t);
  const error='cat: src/app.js: No such file or directory\n';
  append(command(1,{aggregated_output:''})+command(2,{aggregated_output:null})+
    command(3,{status:'failed',exit_code:1,aggregated_output:error}));
  const rows=items().toSorted((a,b)=>a.at-b.at);
  assert.equal(rows[0].outputTokens,0);
  assert.equal(rows[1].outputTokens,null);
  const failed=rows[2];
  assert.equal(failed.failed,true);
  assert.deepEqual(failed.files,[]);
  assert.equal(failed.attributed,false);
  assert.equal(failed.commandTokens,countTokens('cat src/app.js'));
  assert.equal(failed.outputTokens,countTokens(error));
});

test('never returns shell arguments, private directories, user text, or captured output',t=>{
  const {append,read}=fixture(t);
  const shell='curl -H "Authorization: Bearer $PRIVATE_TEST_TOKEN" https://example.invalid/PRIVATE_REQUEST';
  append(line('event_msg',{type:'item_completed',item:{type:'UserMessage',content:[{type:'text',text:'PRIVATE_TEXT'}]}})+
    command(1,{command:['/bin/zsh','-lc',shell],parsed_cmd:[{type:'unknown',cmd:shell}],
      aggregated_output:'PRIVATE_OUTPUT'})+
    command(2,{cwd:'/PRIVATE_WORKSPACE',command:['/bin/zsh','-lc','cat PRIVATE_SUBDIR/app.js'],
      parsed_cmd:[file('PRIVATE_SUBDIR/app.js')]}));
  const report=read(id);
  assert.equal(report.items.length,2);
  assert.ok(report.items.some(item=>item.commandTokens===countTokens(shell)));
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE_|Authorization|Bearer|example\.invalid|\/bin\/zsh/);
});

test('tokenizer markers inside file contents are ordinary text and do not break subsequent records',t=>{
  const {append,items}=fixture(t);
  const output='Literal marker: <|endoftext|>\n';
  append(command(1,{aggregated_output:output})+command(2));
  const rows=items().toSorted((a,b)=>a.at-b.at);
  assert.equal(rows[0].outputTokens,countTokens(output,{disallowedSpecial:new Set()}));
  assert.equal(rows[1].outputTokens,countTokens('hello'));
});

test('flags truncated command output and counts only its recorded text',t=>{
  const {append,items}=fixture(t);
  const cmd="sed -n '6,18p' src/app.js";
  const output='first\n... 50 lines truncated ...\nlast\n';
  append(command(1,{command:['/bin/bash','-c',cmd],parsed_cmd:[{...file('src/app.js'),cmd}],aggregated_output:output}));
  const [item]=items();
  assert.equal(item.truncated,true);
  assert.equal(item.outputTokens,countTokens(output));
  assert.equal(item.commandTokens,countTokens(cmd));
});

test('command output above the default record limit remains countable after a partial append',t=>{
  const {append,items}=fixture(t);
  const output='örnek\n'.repeat(22000);
  assert.ok(Buffer.byteLength(output)>128*1024);
  const next=command(2,{aggregated_output:output});
  append(command(1)+next.slice(0,-10));
  assert.equal(items().length,1);
  append(next.slice(-10));
  const rows=items();
  assert.equal(rows.length,2);
  assert.equal(rows.find(r=>r.at===start+2).outputTokens,countTokens(output));
  assert.doesNotMatch(JSON.stringify(rows),/örnek/);
});

test('only completed command events from the selected chat contribute, including across partial appends',t=>{
  const {home,append,items}=fixture(t);
  appendFileSync(rollout(home,other),command(6,{},other));
  const tail=command(7);
  append(command(1)+command(2,{},other)+line('response_item',{type:'item_completed',item:execution(3)})+
    line('event_msg',{type:'item_started',thread_id:id,item:execution(4)})+
    line('event_msg',{type:'item_completed',thread_id:id,item:{type:'UserMessage',text:command(5)}})+
    '{"type":"event_msg","payload":broken}\n'+tail.slice(0,-1));
  assert.equal(items().length,1);
  append('\n');
  assert.deepEqual(items().map(item=>item.at).sort(),[start+1,start+7]);
  assert.equal(items().length,2);
});

test('a rewritten file invalidates cached reads, and a mismatched session never supplies a result',t=>{
  const {home,path,append,read,items}=fixture(t);
  append(command(1)+command(2));
  assert.equal(items().length,2);
  rollout(home,id);
  append(command(3));
  assert.deepEqual(items().map(item=>item.at),[start+3]);
  writeFileSync(path,line('session_meta',{id:other})+command(4));
  assert.equal(read(id),null);
  assert.equal(read('../'+id),null);
});

test('cached data cannot be returned under another user or account',t=>{
  const {path,read}=fixture(t);
  const scope=(user,account)=>createHash('sha256').update(JSON.stringify([user,account])).digest('hex');
  writeFileSync(path,line('session_meta',{id,creator_user_id:'demo',creator_account_id:'personal'})+command(1));
  assert.equal(read(id,scope('demo','personal')).items.length,1);
  assert.equal(read(id,scope('demo','different')),null);
  assert.equal(read(id,scope('other','personal')),null);
});

test('a compound sed command does not assign one range to all of its files',t=>{
  const {append,items}=fixture(t);
  append(command(1,{command:"sed -n '1,5p' a.js; sed -n '8,11p' b.js",
    parsed_cmd:[file('a.js'),file('b.js')]}));
  const [r]=items();
  assert.equal(r.range,null);
  assert.equal(r.attributed,false);
});

test('same-file operands in one command preserve both reads with a single result',t=>{
  const {append,items}=fixture(t);
  append(command(1,{command:'cat a.js ./a.js',parsed_cmd:[file('a.js'),file('./a.js')],aggregated_output:'hello\nhello\n'}));
  const [r]=items();
  assert.equal(r.files.length,2);
  assert.equal(r.files[0].key,r.files[1].key);
  assert.equal(r.attributed,true);
  assert.equal(r.outputTokens,countTokens('hello\nhello\n'));
});

test('large commands are reported as skipped only after completion and other large events are ignored',t=>{
  const {append,read}=fixture(t);
  const huge='x'.repeat(4*1024*1024);
  append(command(1)+line('response_item',{type:'message',content:huge})+command(2,{aggregated_output:huge}).slice(0,-1));
  assert.equal(read(id).skipped,0);
  append('\n'+command(3));
  assert.equal(read(id).skipped,1);
  assert.equal(read(id).items.length,2);
  append(command(4));
  assert.equal(read(id).skipped,1);
});
