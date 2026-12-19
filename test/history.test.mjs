import {test} from 'node:test';
import assert from 'node:assert/strict';
import {appendFileSync,mkdirSync,mkdtempSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {historyScope,recentUsageFiles,scanRollout} from '../macos/history.mjs';

const id=n=>'01a12345-6789-7abc-9abc-'+n.toString().padStart(12,'0');
const header=(n,meta={})=>JSON.stringify({type:'session_meta',payload:{id:id(n),...meta}})+'\n';
const event=payload=>JSON.stringify({type:'event_msg',payload})+'\n';
const sample=n=>event({type:'token_count',input:n});

function fixture(t) {
  const home=mkdtempSync(join(tmpdir(),'toolbox-history-'));
  const db=new DatabaseSync(join(home,'state_5.sqlite'));
  t.after(()=>{db.close();rmSync(home,{recursive:true,force:true})});
  db.exec(`CREATE TABLE threads(id TEXT,source TEXT,thread_source TEXT,agent_path TEXT,
    creator_user_id TEXT,creator_account_id TEXT,rollout_path TEXT,updated_at INT)`);
  const insert=db.prepare('INSERT INTO threads VALUES (?,?,?,?,?,?,?,?)');
  function add(n,{source='vscode',kind='user',agent=null,user='test-user',account='test-account',
                  dir='sessions',path,meta={},body}={}) {
    const root=join(home,dir);
    mkdirSync(root,{recursive:true});
    const file=path??join(root,'rollout-test-'+id(n)+'.jsonl');
    if (body!=null) writeFileSync(file,header(n,meta)+body);
    insert.run(id(n),source,kind,agent,user,account,file,n);
    return file;
  }
  const scope=n=>historyScope(home,id(n));
  const buffer=Buffer.allocUnsafe(1024*1024+1);
  function read(n=1,old) {
    return recentUsageFiles(home,id(n),(fd,owner,thread,valid)=>{
      const values=[],stats={bytesRead:0};
      const result=scanRollout(fd,old,buffer,stats,valid,records=>{
        for (const line of records) values.push(JSON.parse(line.toString()).payload.input);
        return {};
      });
      return result && {owner,thread,values,...stats,...result};
    }).filter(Boolean);
  }
  return {home,db,add,scope,read};
}

test('history resolves a unique active owner from the newest index and fails closed',t=>{
  const {home,add,scope,read}=fixture(t);
  add(1);add(2);add(3,{user:'another'});add(4,{account:'elsewhere'});
  assert.match(scope(1),/^[a-f0-9]{64}$/);
  assert.equal(scope(1),scope(2));
  assert.notEqual(scope(1),scope(3));
  assert.notEqual(scope(1),scope(4));
  assert.equal(historyScope(home,'../'+id(1)),null);
  assert.equal(scope(99),null);
  add(2,{user:'other'});
  assert.equal(scope(2),null);
  const latest=new DatabaseSync(join(home,'state_10.sqlite'));
  latest.exec('CREATE TABLE threads(id TEXT)');
  latest.close();
  assert.equal(scope(1),null);
  assert.throws(read);
});

test('quota samples only include recent user sessions in the same account plus the active chat',t=>{
  const {add,scope,read}=fixture(t);
  for (let n=1;n<=6;n++) add(n,{dir:n===5?'archived_sessions':'sessions',body:sample(n)});
  for (const [i,meta] of [{account:'elsewhere'},{user:'other'},{agent:'/worker'},
    {source:'exec'},{kind:'agent_created_thread'},{user:null},{account:' '}].entries()) {
    add(i+7,{...meta,body:sample(100)});
    if (i>=2) assert.equal(scope(i+7),null);
  }
  const entries=read();
  assert.deepEqual(entries.map(row=>row.thread),[6,5,4,3,1].map(id));
  assert.ok(entries.every(entry=>entry.owner===scope(1)));
});

test('rejects unrelated files, symlinks, mismatched identities and non-regular entries',t=>{
  const {home,add,read}=fixture(t);
  const body=sample(99);
  add(1,{body,dir:'other'});
  for (const [i,meta] of [{id:id(1)},{creator_user_id:'foreign'},{creator_account_id:'foreign'},
    {thread_source:'subagent'},{source:'cli'}].entries()) add(i+2,{body,meta});
  const file=add(7);
  const elsewhere=join(home,'sessions','rollout-elsewhere-'+id(7)+'.jsonl');
  writeFileSync(elsewhere,header(7)+body);
  symlinkSync(elsewhere,file);
  mkdirSync(add(8));
  add(9,{body,path:join(home,'sessions','rollout-file-'+id(10)+'.jsonl')});
  symlinkSync(elsewhere+'.missing',add(10));
  add(11);
  for (let n=1;n<=11;n++) assert.deepEqual(read(n),[]);
});

test('skips oversized records, reuses unchanged files and reads only the append plus guards',t=>{
  const {add,read}=fixture(t);
  const body='x'.repeat(3*1024*1024)+'\n'+sample(100)+sample(101);
  const file=add(1,{body});
  const [initial]=read();
  assert.equal(initial.bytesRead,Buffer.byteLength(header(1)+body));
  assert.deepEqual(initial.values,[100,101]);
  const [same]=read(1,initial.file);
  assert.equal(same.bytesRead,0);
  assert.deepEqual(same.values,[]);
  appendFileSync(file,sample(102));
  const [next]=read(1,same.file);
  assert.equal(next.bytesRead,Buffer.byteLength(header(1))+64+Buffer.byteLength(sample(102)));
  assert.deepEqual(next.values,[102]);
});

test('resumes at the start of a partial UTF-8 record and waits for the final newline',t=>{
  const {add,read}=fixture(t);
  const line=Buffer.from(event({type:'token_count',label:'İ',input:2}));
  const cut=line.indexOf('İ')+1;
  const file=add(1,{body:sample(1)});
  appendFileSync(file,line.subarray(0,cut));
  const [first]=read();
  assert.deepEqual(first.values,[1]);
  appendFileSync(file,line.subarray(cut,-1));
  const [pending]=read(1,first.file);
  assert.deepEqual(pending.values,[]);
  appendFileSync(file,'\n'+sample(3));
  assert.deepEqual(read(1,pending.file)[0].values,[2,3]);
});

test('revalidates rewritten, truncated or replaced logs before resuming',t=>{
  const {add,read}=fixture(t);
  const file=add(1,{body:sample(1)});
  let [old]=read();
  for (const value of [123,4,56]) {
    const replacement=header(1)+sample(value);
    if (value===56) {
      writeFileSync(file+'.new',replacement);
      renameSync(file+'.new',file);
    } else writeFileSync(file,replacement);
    [old]=read(1,old.file);
    assert.equal(old.resumed,false);
    assert.deepEqual(old.values,[value]);
  }
  writeFileSync(file,header(1,{creator_user_id:'different'})+sample(10));
  assert.deepEqual(read(1,old.file),[]);
});
