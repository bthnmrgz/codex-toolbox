import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {appendFileSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createDesktop} from '../macos/library.mjs';
import {rollout,record} from './fixtures.mjs';

const first='01a12345-6789-7abc-9abc-111111111111';
const second='01a12345-6789-7abc-9abc-222222222222';
const archived='01a12345-6789-7abc-9abc-333333333333';
const agent='01a12345-6789-7abc-9abc-444444444444';
function fixture(t) {
  const home=mkdtempSync(join(tmpdir(),'toolbox-desktop-'));
  const db=new DatabaseSync(join(home,'state_5.sqlite'));
  db.exec('CREATE TABLE threads(id TEXT,name TEXT,archived INT,agent_path TEXT,recency_at_ms INT,updated_at INT,title TEXT)');
  const add=db.prepare('INSERT INTO threads VALUES (?,?,?,?,?,?,?)');
  add.run(first,'İş takibi',0,null,10,1,'Unrelated message text');
  add.run(second,null,0,null,100,2,'Private first message');
  add.run(archived,'Old',1,null,99,6,'Archived');
  add.run(agent,'Background',0,'/worker',110,3,'Agent');
  db.close();
  rollout(home,first,411);
  const secondFile=rollout(home,second,925);
  rollout(home,agent,601);
  const native=createDesktop(home);
  t.after(()=>{native.close();rmSync(home,{recursive:true,force:true})});
  return {home,run:native.run,secondFile};
}

test('desktop chat selection never substitutes a newer thread and does not expose message bodies', t=>{
  const {run}=fixture(t);
  const {chats}=run({op:'chats'});
  assert.deepEqual(chats.map(c=>c.id),[second,first]);
  assert.equal(chats[0].name,'Sohbet · 222222');
  assert.deepEqual(run({op:'chats',query:'is takibi'}).chats.map(c=>c.id),[first]);
  for (const thread of [null,'',agent,archived,'../x',undefined]) {
    const state=run({op:'state',thread});
    assert.equal(state.chat,null);
    assert.equal(state.usage,null);
  }
  assert.equal(run({op:'state',thread:first}).usage.last.input,411);
  assert.equal(run({op:'state',thread:second}).usage.last.input,925);
});
test('desktop reads usage without creating personal storage or accepting retired operations',t=>{
  const {home,run}=fixture(t);
  const state=run({op:'state',thread:first});
  assert.deepEqual(Object.keys(state).sort(),['chat','chrome','usage','weekly']);
  for (const op of ['change','suggestionScope','suggestions']) {
    assert.throws(()=>run({op,thread:first}),/Bilinmeyen işlem/);
  }
  assert.deepEqual(readdirSync(home).sort(),['sessions','state_5.sqlite']);
});

test('upgrading leaves existing personal files untouched even if they are not readable as databases',t=>{
  const {home}=fixture(t);
  const dir=join(home,'codex-toolbox');
  mkdirSync(dir);
  const file=join(dir,'library.sqlite');
  writeFileSync(file,'old data');
  const desktop=createDesktop(home);
  try {
    assert.equal(desktop.run({op:'state',thread:second}).usage.last.input,925);
  } finally {desktop.close()}
  assert.deepEqual(readdirSync(dir),['library.sqlite']);
  assert.equal(readFileSync(file,'utf8'),'old data');
});

function desktopSettings(t,home) {
  const db=new DatabaseSync(join(home,'.codex-global-state.sqlite'));
  t.after(()=>db.close());
  db.exec('CREATE TABLE settings(scope TEXT,key TEXT,value TEXT, PRIMARY KEY(scope,key)) WITHOUT ROWID');
  const set=db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?,?)');
  const owner='1'.repeat(64);
  const activate=(id=owner)=>set.run('global','electron-renderer-content-owner',JSON.stringify(id));
  const route=(value,id=owner)=>set.run('electron-owner-atoms:'+id,'desktop-last-route-v1',JSON.stringify(value));
  activate();
  return {db,activate,route,owner};
}

test('macOS follows only appearance settings and current profile zoom, including live edits',t=>{
  const {home,run}=fixture(t);
  const {db,owner,activate}=desktopSettings(t,home);
  const read=()=>run({op:'state',follow:true}).chrome;
  assert.deepEqual(read(),{mode:'system',zoom:1,light:{},dark:{}});
  db.prepare('INSERT INTO settings VALUES (?,?,?)').run('electron-owner-atoms:'+owner,'electron:window-zoom','1.1');
  const config=join(home,'config.toml');
  writeFileSync(config,'[desktop]\nappearanceTheme = "light"\n[desktop.appearanceLightChromeTheme]\nink = "#37352f"\nsurface = "#ffffff" # default\nsecret = "private"\n[desktop.appearanceLightChromeTheme.fonts]\nui = "Inter"\n[other]\naccent = "#123123"');
  assert.deepEqual(read(),{mode:'light',zoom:1.1,light:{ink:'#37352f',surface:'#ffffff',font:'Inter'},dark:{}});
  activate('2'.repeat(64));
  writeFileSync(config,'[desktop]\nappearanceTheme = "dark"\n[desktop.appearanceDarkChromeTheme]\nsurface = "#202020"\nink = "not a color"');
  assert.deepEqual(read(),{mode:'dark',zoom:1,light:{},dark:{surface:'#202020'}});
});

test('automatic mode tracks navigation without messages and ignores a busier background thread', t=>{
  const {home,run,secondFile}=fixture(t);
  const {route}=desktopSettings(t,home);
  const request={op:'state',follow:true,thread:second};
  route({route:'/local/'+first,row:{sidebarThreadLocationId:'pinned'}});
  assert.deepEqual(run({op:'route',thread:second}),{routeID:first});
  const original=run(request);
  assert.equal(original.routeID,first);
  assert.equal(original.chat.id,first);
  assert.equal(original.usage.last.input,411);
  appendFileSync(secondFile,record(3021));
  assert.equal(run(request).usage.last.input,411);
  const probe={...request,probe:true,knownThread:first};
  assert.deepEqual(run(probe),{unchanged:true});
  route('/local/'+second+'?tab=review');
  assert.deepEqual(run({op:'route'}),{routeID:second});
  const switched=run(probe);
  assert.equal(switched.chat.id,second);
  assert.equal(switched.usage.last.input,3021);
  assert.equal(switched.chrome,undefined);
  route('/local/'+first);
  assert.equal(run({...probe,knownThread:second}).chat.id,first);
  route('/');
  assert.deepEqual(run({op:'route'}),{routeID:null});
  const empty=run(probe);
  assert.equal(empty.chat,null);
  assert.equal(empty.usage,null);
  assert.equal(empty.routeID,null);
});

test('active chat input keeps accumulating when compaction shrinks the last request',t=>{
  const {home,run,secondFile}=fixture(t);
  const {route}=desktopSettings(t,home);
  route('/local/'+second);
  const read=()=>run({op:'state',follow:true}).usage;
  appendFileSync(secondFile,record(230000));
  const before=read();
  assert.equal(before.last.input,230000);
  assert.equal(before.total.input,2760000);

  const compacted=JSON.stringify({type:'event_msg',payload:{type:'context_compacted'}})+'\n';
  const next=JSON.parse(record(14000));
  next.payload.info.total_token_usage={input_tokens:2774000,cached_input_tokens:122000,output_tokens:246};
  const snapshot=JSON.stringify(next);
  appendFileSync(secondFile,compacted+snapshot);
  assert.deepEqual(read(),before);
  appendFileSync(secondFile,'\n'+snapshot+'\n');
  const after=read();
  assert.equal(after.last.input,14000);
  assert.equal(after.total.input,2774000);
  assert.equal(after.total.input-before.total.input,after.last.input);
});

test('a route change during a lookup discards the stale chat and asks for a fresh read',t=>{
  const {home,run}=fixture(t);
  const {route}=desktopSettings(t,home);
  route('/local/'+first);
  // Publish another route between the first settings snapshot and the usage read.
  const result=run({op:'state',follow:true,get probe() {
    route('/local/'+second);
    return false;
  }});
  assert.deepEqual(result,{retryRoute:true});
  assert.equal(run({op:'state',follow:true}).usage.last.input,925);
});

test('the current desktop owner determines the only valid route',t=>{
  const {home,run}=fixture(t);
  const {route,activate,db,owner}=desktopSettings(t,home);
  const other='2'.repeat(64);
  const request={op:'state',follow:true};
  route('/local/'+first);
  route({route:'/local/'+second},other);
  assert.equal(run(request).chat.id,first);
  activate(other);
  assert.equal(run(request).chat.id,second);
  activate('signed-out');
  assert.equal(run(request).chat,null);
  activate('3'.repeat(64));
  assert.equal(run(request).chat,null);
  activate(owner);
  db.prepare("UPDATE settings SET value='broken' WHERE scope=?").run('electron-owner-atoms:'+owner);
  assert.equal(run(request).usage,null);
  assert.equal(run({op:'state',thread:second}).chat.id,second);
});

test('missing settings, non-chat routes, archived chats and agents never borrow another count',t=>{
  const {home,run}=fixture(t);
  const request={op:'state',follow:true,thread:second};
  assert.equal(run(request).usage,null);
  const {route,db}=desktopSettings(t,home);
  for(const value of [null,{},'/settings','/new','/remote/'+first,'/local/'+agent,'/local/'+archived,
                     'https://example.org/local/'+first,'/local/../'+first,'/local/'+first+'/unknown',
                     {route:'/local/'+first+'#tab'+'x'.repeat(17000)}]){
    route(value);
    const result=run(request);
    assert.equal(result.chat,null);
    assert.equal(result.usage,null);
  }
  route('/local/'+first);
  db.exec('BEGIN EXCLUSIVE');
  try {assert.equal(run(request).usage,null)} finally {db.exec('ROLLBACK')}
  assert.equal(run(request).chat.id,first);
});
