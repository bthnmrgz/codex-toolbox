import {test as base,expect} from '@playwright/test';
import {AxeBuilder} from '@axe-core/playwright';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {mkdtempSync,rmSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {rollout,record} from './fixtures.mjs';
const id='01a12345-6789-7abc-9abc-111111111111';
let bridge;
base.beforeAll(async()=>{
  const bundle=await build({entryPoints:['test/bridge.js'],write:false,platform:'browser',bundle:true,format:'iife',minify:true});
  bridge=bundle.outputFiles[0].text;
});
const test=base.extend({
  panel:async({page},use)=>{
    const home=mkdtempSync(join(tmpdir(),'toolbox-ui-'));
    const file=rollout(home,id,8420);
    const client=new Client({name:'toolbox-test',version:'1.0'});
    const transport=new StdioClientTransport({command:process.execPath,args:[resolve('plugins/codex-toolbox/dist/main.mjs')],
      env:{CODEX_HOME:home,HOME:home}});
    await client.connect(transport);
    const tool=(name,args={})=>client.callTool({name,arguments:args,_meta:{threadId:id}});
    const {resources}=await client.listResources();
    const {contents}=await client.readResource({uri:resources[0].uri});
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
    page.on('console',msg=>{if(msg.type()==='error') console.error(msg.text().slice(0,320))});
    await page.exposeFunction('tool',tool);
    await page.route('https://test.invalid/',route=>route.fulfill({contentType:'text/html',body:
      '<!doctype html><html lang="en"><head><title>Test host</title><style>body{margin:0}iframe{width:100vw;height:100dvh;display:block;border:0}</style></head><body></body></html>'}));
    await page.goto('https://test.invalid/');
    await page.addScriptTag({content:bridge});
    const frame=page.frameLocator('iframe');
    async function mount(options={}) {
      await page.evaluate(args=>window.mount(args),{html:contents[0].text,...options});
      await expect(frame.locator('#total')).toHaveText('101,040');
      await expect(frame.locator('#refresh')).toBeEnabled();
    }
    try {
      await use({frame,mount,file,tool});
      expect(errors).toEqual([]);
    } finally {
      await client.close();
      rmSync(home,{recursive:true,force:true});
    }
  }
});

test('refresh shows cumulative totals in the host theme',async({page,panel})=>{
  const {frame:f,mount,file}=panel;
  await mount();
  await expect(f.locator('#cache')).toHaveText('4,210');
  await expect(f.locator('#uncached')).toHaveText('96,830');
  await expect(f.locator('#output')).toHaveText('123');
  await expect(f.locator('#weekly')).toHaveText('—');
  await expect(f.locator('#credits')).toHaveText('—');
  await expect(f.getByRole('button')).toHaveCount(1);
  await page.evaluate(()=>window.changeTheme('dark',{'--color-background-primary':'#202123'}));
  await expect(f.locator('html')).toHaveCSS('color-scheme','dark');
  await expect(f.locator('html')).toHaveCSS('background-color','rgb(32, 33, 35)');
  appendFileSync(file,record(11111));
  await f.getByRole('button',{name:'Refresh usage'}).click();
  await expect(f.locator('#total')).toHaveText('133,332');
});

test('the panel hides stale usage when a thread is unavailable or changes',async({page,panel})=>{
  const {frame:f,mount}=panel;
  await mount();
  await page.evaluate(thread=>window.sendState({thread,usage:null}),id);
  await expect(f.locator('#status')).toContainText('No usage recorded');
  await expect(f.locator('#metrics')).not.toBeVisible();
  await page.evaluate(()=>window.sendState({thread:null}));
  await expect(f.locator('#status')).toContainText('Open this panel');
  await page.evaluate(()=>window.sendState({thread:'other',usage:{total:{input:10}}}));
  await expect(f.locator('#status')).toContainText('chat changed');
  await expect(f.locator('#metrics')).not.toBeVisible();
});

for (const [width,height,theme] of [[380,820,'light'],[380,820,'dark'],[320,600,'dark'],[620,780,'light']]) {
  test('layout and keyboard access '+width+' '+theme,async({page,panel})=>{
    const {frame:f,mount}=panel;
    await page.setViewportSize({width,height});
    await mount({theme});
    const state=(await panel.tool('toolbox_state'))._meta.toolbox;
    state.credits={uncached:3.5,cached:0.13,output:0.05,total:3.68};
    state.weekly={chatPercent:0.006,resetsAt:Math.floor(Date.now()/1000)+86400};
    await page.evaluate(s=>window.sendState(s),state);
    await expect(f.locator('#weekly')).toHaveText('<0.01%');
    await expect(f.locator('#quota-note')).toContainText('Estimate for this chat');
    await expect(f.locator('#credits')).toHaveText('3.68');
    await expect(f.locator('#cost-note')).toContainText('Standard');
    const path=process.env.TOOLBOX_CAPTURE;
    if (path) await page.screenshot({path:join(path,'panel-'+width+'-'+theme+'.png')});
    const dimensions=async()=>f.locator('html').evaluate(el=>[el.scrollWidth-el.clientWidth,
      ...Array.from(el.querySelectorAll('main,header,section,footer')).map(n=>n.scrollWidth-n.clientWidth)]);
    expect(Math.max(...await dimensions())).toBe(0);
    await f.locator('#refresh').focus();
    await page.keyboard.press('Tab');
    await expect(f.locator('summary')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(f.locator('#cached-cost')).toHaveText('0.13');
    await expect(f.locator('#cached-cost')).toBeVisible();
    expect(Math.max(...await dimensions())).toBe(0);
    if (path) await page.screenshot({path:join(path,'credits-'+width+'-'+theme+'.png')});
    if(width===380) {
      const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
      expect(result.violations.map(v=>[v.id,v.nodes.map(n=>n.target)])).toEqual([]);
    }
  });
}
