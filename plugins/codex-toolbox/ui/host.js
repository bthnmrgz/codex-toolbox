import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import manifest from '../.codex-plugin/plugin.json' with { type:'json' };

const app = new App({name:manifest.name,version:manifest.version},
  {availableDisplayModes:['fullscreen','inline']},{autoResize:false,strict:true});
const variables = new Set();
function theme() {
  const ctx = app.getHostContext();
  if (ctx?.theme === 'dark' || ctx?.theme === 'light') applyDocumentTheme(ctx.theme);
  const styles = ctx?.styles?.variables ?? {};
  for (const key of variables) if (!(key in styles)) document.documentElement.style.removeProperty(key);
  variables.clear();
  for (const key of Object.keys(styles)) variables.add(key);
  applyHostStyleVariables(styles);
}

export async function connect(onState) {
  if (window.parent === window) throw new Error('Open this panel in Codex.');
  app.onhostcontextchanged = theme;
  app.ontoolresult = result => {
    if (result?._meta?.toolbox) onState(result._meta.toolbox);
  };
  await app.connect(undefined,{timeout:10000});
  theme();
}

export async function refresh() {
  const result = await app.callServerTool({name:'toolbox_state',arguments:{}},{timeout:12000});
  if (result.isError || !result._meta?.toolbox) throw new Error('Usage unavailable');
  return result._meta.toolbox;
}

export function canAsk() {
  return !!app.getHostCapabilities()?.message?.text;
}

export async function ask(question) {
  const result=await app.sendMessage({
    role:'user',content:[{type:'text',text:question}]
  },{timeout:12000});
  return !result.isError;
}
