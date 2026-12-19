import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

// Read the key from the fragment to keep it out of HTTP request URLs.
const key=location.hash.slice(1) || sessionStorage.getItem('toolbox');
if (key) sessionStorage.setItem('toolbox',key);
history.replaceState(null,'','/');
const frame=document.querySelector('iframe');
const colors=matchMedia('(prefers-color-scheme: dark)');
const context=()=>({theme:colors.matches?'dark':'light',displayMode:'fullscreen'});
const host=new AppBridge(null,{name:'toolbox-local-view',version:'1.0.0'},
  {serverTools:{}},{hostContext:context()});
colors.addEventListener('change',()=>host.setHostContext(context()));
host.oncalltool=async ({name,arguments:args})=>{
  const response=await fetch('/tool',{
    method:'POST',
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
    body:JSON.stringify({name,args})
  });
  if (!response.ok) throw new Error('Could not connect to the local panel.');
  return response.json();
};
host.oninitialized=async()=>host.sendToolInput({arguments:{}});
await host.connect(new PostMessageTransport(frame.contentWindow,frame.contentWindow));
frame.src='/panel';
