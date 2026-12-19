import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

// A test-only host. The actual UI still runs in a separate iframe using the public protocol.
window.mount = async ({html,theme='light',messages='accepted'})=>{
  document.querySelector('iframe')?.remove();
  const frame=document.createElement('iframe');
  frame.title='Codex Toolbox';
  document.body.append(frame);
  const capabilities={serverTools:{}};
  if (messages) capabilities.message=messages==='images' ? {image:{}} : {text:{}};
  const bridge=new AppBridge(null,{name:'test-host',version:'1.0.0'},
    capabilities,{hostContext:{theme,displayMode:'fullscreen'}});
  window.sent=[];
  if (messages) bridge.onmessage=async ({role,content})=>{
    window.sent.push({role,content});
    if (messages==='deferred') await new Promise(resolve=>{window.finishSend=resolve});
    if (messages==='error') throw new Error('No confirmation');
    return {isError:messages==='rejected'};
  };
  window.changeTheme=(theme,variables)=>bridge.setHostContext({theme,styles:{variables}});
  window.sendState=toolbox=>bridge.sendToolResult({content:[],_meta:{toolbox}});
  bridge.oncalltool=({name,arguments:args})=>window.tool(name,args);
  bridge.oninitialized=async()=>{
    await bridge.sendToolInput({arguments:{}});
    await bridge.sendToolResult(await window.tool('open_toolbox',{}));
  };
  await bridge.connect(new PostMessageTransport(frame.contentWindow,frame.contentWindow));
  frame.srcdoc=html;
};
