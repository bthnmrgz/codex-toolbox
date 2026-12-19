import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

// A test-only host. The actual UI still runs in a separate iframe using the public protocol.
window.mount = async ({html,theme='light'})=>{
  document.querySelector('iframe')?.remove();
  const frame=document.createElement('iframe');
  frame.title='Codex Toolbox';
  document.body.append(frame);
  const bridge=new AppBridge(null,{name:'test-host',version:'1.0.0'},
    {serverTools:{}},{hostContext:{theme,displayMode:'fullscreen'}});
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
