import {build} from 'esbuild';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,existsSync,renameSync,rmSync,appendFileSync,lstatSync} from 'node:fs';
import {bundleID as developerID,localBundleID,localIdentity,signLocal,verifyLocal,checkLocalReader,signRelease,signWatcher,verifyUpgrade} from './mac-signing.mjs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';

if (process.platform!=='darwin') throw new Error('macOS gerekir.');
const here=fileURLToPath(new URL('../',import.meta.url));
process.chdir(here);
const {version}=JSON.parse(readFileSync('package.json','utf8'));
const test=process.argv.includes('--test');
const local=process.argv.includes('--local');
if (local && (test || process.argv.includes('--previous'))) throw new Error('Choose one build mode.');
const bundleID=local?localBundleID:developerID;
const out=process.argv.indexOf('--out');
const directory=out<0?resolve('macos/build'):resolve(process.argv[out+1]);
const title=test?'UsageTest':'Codex Usage';
const identity=test || local?null:localIdentity();
const current=join(directory,title+'.app');
const previous=process.argv.indexOf('--previous');
mkdirSync(directory,{recursive:true});
const stage=test?directory:mkdtempSync(join(directory,'.stage-'));
const app=join(stage,title+'.app');
const backup=join(stage,'previous.backup');
if (!test) process.once('exit',()=>{
  // Leave the backup intact if a replacement and its rollback both failed.
  if (!existsSync(backup)) rmSync(stage,{recursive:true,force:true});
});
const dest=join(app,'Contents');
const resources=join(dest,'Resources');
const binary=join(dest,'MacOS','CodexUsage');
const cache=resolve(process.env.TOOLBOX_BUILD_DIR||join(here,'macos/build'));
mkdirSync(cache,{recursive:true});
mkdirSync(join(dest,'MacOS'),{recursive:true});
mkdirSync(resources,{recursive:true});
const run=(cmd,args)=>execFileSync(cmd,args,{stdio:'inherit'});
const inputs=['App','AutoStart','MenuShortcut','Content','UsageOverview','ComparePlans','InputDetails','SourceDetails','Library','Launcher','UsageChat','Theme','ShareAnchor',...(test?['Smoke']:[])].map(name=>'macos/'+name+'.swift');
const swift=['swiftc','-swift-version','5','-target',(process.arch==='arm64'?'arm64':'x86_64')+'-apple-macosx14.0',
    '-module-cache-path',join(cache,'SwiftCache')];
if (local) swift.push('-D','LOCAL_INSTALL');
run('xcrun',[...swift,...(test?['-D','TOOLBOX_TEST']:['-O']),'-o',binary,...inputs]);
await build({absWorkingDir:here,entryPoints:['macos/library.mjs'],outdir:resources,splitting:true,outExtension:{'.js':'.mjs'},
  bundle:true,minify:true,legalComments:'inline',platform:'node',target:'node22.13',format:'esm',
  banner:{js:"import {createRequire} from 'node:module'; const require=createRequire(import.meta.url);"}});
writeFileSync(join(resources,'THIRD-PARTY-NOTICES.txt'),
  readFileSync('plugins/codex-usage/dist/THIRD-PARTY-NOTICES.txt','utf8')+
  '\n\ngpt-tokenizer · o200k_base\n'+readFileSync('node_modules/gpt-tokenizer/LICENSE','utf8'));
// ICNS accepts the original 256px PNG for both 128pt @2x and 256pt @1x.
// Packing those two entries directly also works inside a non-GUI build agent.
function iconChunk(type,bytes) {
  const header=Buffer.alloc(8);
  header.write(type);
  header.writeUInt32BE(bytes.length+8,4);
  return Buffer.concat([header,bytes]);
}
const png=readFileSync('plugins/codex-usage/assets/toolbox.png');
writeFileSync(join(resources,'Toolbox.icns'),iconChunk('icns',Buffer.concat([iconChunk('ic13',png),iconChunk('ic08',png)])));
const plist=join(dest,'Info.plist');
const metadata={
  CFBundleIdentifier:bundleID+(test?'.smoke':''),
  CFBundleName:title,CFBundleDisplayName:title,CFBundleExecutable:'CodexUsage',CFBundlePackageType:'APPL',
  CFBundleIconFile:'Toolbox',CFBundleShortVersionString:version,CFBundleVersion:version,
  CFBundleDevelopmentRegion:'tr',LSMinimumSystemVersion:'14.0',LSUIElement:true,
  NSHighResolutionCapable:true,NSPrincipalClass:'NSApplication',ToolboxNode:process.execPath
};
writeFileSync(plist,JSON.stringify(metadata));
run('/usr/bin/plutil',['-convert','xml1',plist]);
if (test) {
  run('/usr/bin/codesign',['--force','--sign','-','--timestamp=none',app]);
  run('/usr/bin/codesign',['--verify','--strict',app]);
} else {
  const agentDir=join(dest,'Library','LaunchAgents');
  const agent=join(agentDir,bundleID+'.watcher.plist');
  const helper=join(dest,'Helpers','UsageWatcher');
  mkdirSync(agentDir,{recursive:true});
  mkdirSync(join(dest,'Helpers'),{recursive:true});
  run('xcrun',[...swift,'-O','-parse-as-library','-o',helper,'macos/AutoStart.swift','macos/Watcher.swift']);
  if (local) signLocal(helper,bundleID+'.watcher');
  else signWatcher(helper,identity);
  writeFileSync(agent,JSON.stringify({
    Label:bundleID+'.watcher',BundleProgram:'Contents/Helpers/UsageWatcher',
    KeepAlive:true,ThrottleInterval:10,LimitLoadToSessionType:'Aqua',ProcessType:'Background'
  }));
  run('/usr/bin/plutil',['-convert','xml1',agent]);
  if (local) {
    signLocal(app,bundleID);
    verifyLocal(app);
    checkLocalReader(app);
  } else signRelease(app,identity);
  if (previous>=0) verifyUpgrade(resolve(process.argv[previous+1]),app);
  if (lstatSync(current,{throwIfNoEntry:false})) {
    if (local) verifyLocal(current);
    else verifyUpgrade(current,app);
    renameSync(current,backup);
  }
  try { renameSync(app,current); }
  catch (error) {
    if (existsSync(backup)) renameSync(backup,current);
    throw error;
  }
  rmSync(backup,{recursive:true,force:true});
}
console.log('macOS '+version+' · '+current);

if (test) {
  const {DatabaseSync}=await import('node:sqlite');
  const {rollout,record}=await import('../test/fixtures.mjs');
  const home=mkdtempSync(join(tmpdir(),'toolbox-mac-check-'));
  const first='01a12345-6789-7abc-9abc-111111111111';
  const second='01a12345-6789-7abc-9abc-222222222222';
  const file=rollout(home,first);
  const secondFile=rollout(home,second);
  const db=new DatabaseSync(join(home,'state_5.sqlite'));
  db.exec('CREATE TABLE threads(id TEXT,name TEXT,archived INT,agent_path TEXT,updated_at INT)');
  const add=db.prepare('INSERT INTO threads VALUES (?,?,?,?,?)');
  add.run(first,'Optimize the dashboard',0,null,1786050000);
  add.run(second,'Review the mobile layout',0,null,1786050900);
  add.run('01a12345-6789-7abc-9abc-333333333333','Alt görev',0,'/foo',1786051000);
  add.run('01a12345-6789-7abc-9abc-444444444444','Eski',1,null,1786052000);
  db.exec(`ALTER TABLE threads ADD COLUMN source TEXT DEFAULT 'vscode';
    ALTER TABLE threads ADD COLUMN thread_source TEXT DEFAULT 'user';
    ALTER TABLE threads ADD COLUMN creator_user_id TEXT DEFAULT 'demo';
    ALTER TABLE threads ADD COLUMN creator_account_id TEXT DEFAULT 'local';
    ALTER TABLE threads ADD COLUMN model TEXT DEFAULT 'gpt-6.3-astra';
    ALTER TABLE threads ADD COLUMN rollout_path TEXT;`);
  for (const [id,path] of [[first,file],[second,secondFile]]) {
    db.prepare('UPDATE threads SET rollout_path=?,updated_at=?,model=? WHERE id=?').run(path,Math.floor(Date.now()/1000),id===first?'gpt-6.3-astra':'gpt-6.2-sol',id);
  }
  db.close();
  // Two concurrent chats share the same plan window, with different weights.
  const now=Math.floor(Date.now()/1000);
  function snapshot(value,used,seconds) {
    const item=JSON.parse(record(value));
    item.payload.info.total_token_usage.cached_input_tokens=value*9+Math.floor(value/2);
    item.timestamp=new Date((now-seconds)*1000).toISOString();
    item.payload.rate_limits={limit_id:'codex',plan_type:'promax',
      primary:{window_minutes:10080,used_percent:used,resets_at:now+259200}};
    return JSON.stringify(item)+'\n';
  }
  function populate(path,id,amount) {
    let input=0,cached=0,output=0,seq=0;
    const model=id===first?'gpt-6.3-astra':'gpt-6.2-sol';
    const emit=(type,payload)=>appendFileSync(path,JSON.stringify({type,payload,
      timestamp:new Date((now-300+seq*10)*1000).toISOString()})+'\n');
    const labels=id===first?['Speed up search','Refine the layout','Test the changes']:
      ['Review the menu','Check the mobile view','Move the button'];
    for (const [i,label] of labels.entries()) {
      const turn_id='turn-'+i;
      emit('event_msg',{type:'task_started',turn_id});
      for (const kind of ['UserMessage','CommandExecution','FileChange','CommandExecution']) {
        const item={type:kind};
        if (kind==='UserMessage') item.content=[{type:'text',text:label}];
        if (kind==='CommandExecution') {
          const file=id===first?'Library.swift':'Launcher.swift';
          const [cmd,paths,size]=[
            ["sed -n '1,80p' macos/"+file,[file],80],
            ['git diff --stat',[],4],
            ["sed -n '81,140p' macos/"+file,[file],60],
            ['cat macos/App.swift',['App.swift'],95],
            ['cat macos/App.swift macos/Theme.swift',['App.swift','Theme.swift'],130],
            ['cat macos/Theme.swift macos/Theme.swift',['Theme.swift','Theme.swift'],70]
          ][(seq-1)/2];
          Object.assign(item,{id:'cmd-'+seq,status:'completed',exit_code:0,cwd:'/sample',
            command:['/bin/zsh','-lc',cmd],aggregated_output:('let value = items.count + '+seq+'\n').repeat(size),
            parsed_cmd:paths.length?paths.map(name=>({type:'read',name,path:'macos/'+name,cmd})):[{type:'unknown',cmd}]});
        }
        emit('event_msg',{type:'item_completed',item,turn_id,thread_id:id});
        seq++;
        const value=amount/10*[5,14,10,11,7,16,8,9,6,15,9,10][seq-1];
        const hit=value-amount/10*[3,4,1,2,0,3,2,1,1,2,1,5][seq-1];
        input+=value; cached+=hit;
        const usage={input_tokens:value,cached_input_tokens:hit,output_tokens:seq===12?13:10};
        output+=usage.output_tokens;
        const thread_token_usage={input_tokens:input,cached_input_tokens:cached,output_tokens:output};
        emit('token_usage_record',{thread_id:id,turn_id,response_id:'res-'+seq,model,usage,thread_token_usage});
        emit('event_msg',{type:'token_count',info:{last_token_usage:usage,total_token_usage:thread_token_usage}});
      }
    }
  }
  populate(file,first,8420);
  populate(secondFile,second,1010);
  const compact=JSON.parse(snapshot(8420,56,40));
  compact.payload.info.last_token_usage={input_tokens:0,cached_input_tokens:0,output_tokens:0};
  const reset=JSON.stringify({type:'event_msg',payload:{type:'context_compacted'}})+'\n'+JSON.stringify(compact)+'\n';
  appendFileSync(file,snapshot(8420,56,40));
  appendFileSync(secondFile,snapshot(1010,62,20));
  // Test-only copies stand in for the desktop app navigating between two chats.
  const owner='a'.repeat(64);
  for (const [file,id] of [['.codex-global-state.sqlite',first],['other.sqlite',second],['new.sqlite',null]]) {
    const settings=new DatabaseSync(join(home,file));
    settings.exec('CREATE TABLE settings(scope TEXT,key TEXT,value TEXT,PRIMARY KEY(scope,key)) WITHOUT ROWID');
    const set=settings.prepare('INSERT INTO settings VALUES (?,?,?)');
    set.run('global','electron-renderer-content-owner',JSON.stringify(owner));
    set.run('electron-owner-atoms:'+owner,'electron:window-zoom','1.1');
    set.run('electron-owner-atoms:'+owner,'desktop-last-route-v1',JSON.stringify({route:id?'/local/'+id:'/'}));
    settings.close();
  }
  try {
    execFileSync(binary,['--test-ui'],{
      env:{...process.env,CODEX_HOME:home,TOOLBOX_TEST_OUTPUT:directory,
        TOOLBOX_TEST_ROLLOUT:file,TOOLBOX_TEST_COMPACT:reset,TOOLBOX_TEST_NEXT:snapshot(12345,63,1)},stdio:'inherit',timeout:45000});
  } finally {rmSync(home,{recursive:true,force:true})}
}
