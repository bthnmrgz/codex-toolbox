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
    const transport=new StdioClientTransport({command:process.execPath,args:[resolve('plugins/codex-usage/dist/main.mjs')],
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
  await expect(f.getByRole('button')).toHaveCount(2);
  await page.evaluate(()=>window.changeTheme('dark',{'--color-background-primary':'#202123'}));
  await expect(f.locator('html')).toHaveCSS('color-scheme','dark');
  await expect(f.locator('html')).toHaveCSS('background-color','rgb(32, 33, 35)');
  appendFileSync(file,record(11111));
  await f.getByRole('button',{name:'Refresh usage'}).click();
  await expect(f.locator('#total')).toHaveText('133,332');
});

test('Explain usage sends only the latest question once after an explicit click',async({page,panel})=>{
  const {frame:f,mount,file,tool}=panel;
  await mount({messages:'deferred'});
  const button=f.getByRole('button',{name:'Explain usage'});
  await expect(button).toBeVisible();
  await button.evaluate(el=>el.click());
  expect(await page.evaluate(()=>window.sent)).toEqual([]);
  appendFileSync(file,record(12345));
  const {question}=(await tool('usage_state'))._meta.toolbox;
  expect(question).toBeTruthy();
  await button.dblclick();
  await expect(f.locator('#feedback')).toContainText('Asking Codex');
  await expect(button).toBeDisabled();
  await expect(f.locator('#total')).toHaveText('148,140');
  await page.evaluate(()=>window.finishSend());
  await expect(f.locator('#feedback')).toHaveText('Sent to this chat.');
  await expect(button).toBeEnabled();
  expect(await page.evaluate(()=>window.sent)).toEqual([{role:'user',content:[{type:'text',text:question}]}]);
});

test('unsupported hosts, changed chat and missing questions never enable a send',async({page,panel})=>{
  const {frame:f,mount}=panel;
  for (const messages of [false,'images']) {
    await mount({messages});
    await expect(f.locator('#explain')).toBeHidden();
  }
  await mount();
  await page.evaluate(thread=>window.sendState({thread,usage:{total:{input:0}}}),id);
  await expect(f.locator('#explain')).toBeHidden();
  await f.locator('#refresh').click();
  await expect(f.locator('#explain')).toBeVisible();
  await page.evaluate(()=>{
    const call=window.tool;
    window.tool=async(...args)=>{
      const result=await call(...args);
      result._meta.toolbox.thread='other';
      return result;
    };
  });
  await f.locator('#explain').click();
  await expect(f.locator('#status')).toContainText('chat changed');
  expect(await page.evaluate(()=>window.sent)).toEqual([]);
});

test('host rejections and unconfirmed messages give feedback without retrying',async({page,panel})=>{
  for (const [messages,notice] of [['rejected','declined'],['error','confirm delivery']]) {
    await panel.mount({messages});
    const button=panel.frame.locator('#explain');
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(panel.frame.locator('#feedback')).toContainText(notice);
    await expect(button).toBeEnabled();
    expect(await page.evaluate(()=>window.sent.length)).toBe(1);
  }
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

const comparison={
  model:'GPT-6.3 Astra',
  rows:[
    {plan:'Plus',percent:121.56,current:false},
    {plan:'Pro 100',percent:21.93,current:false},
    {plan:'Pro 200',percent:10.97,current:false},
    {plan:'Pro 500',percent:4.68,current:true}
  ]
};

test('Compare distinguishes zero, tiny and unavailable estimates and discards stale rows',async({page,panel})=>{
  const {frame:f,mount,tool}=panel;
  await mount();
  const state=(await tool('usage_state'))._meta.toolbox;
  const send=weekly=>page.evaluate(s=>window.sendState(s),{...state,weekly});
  await f.locator('#compare summary').click();
  await expect(f.locator('#comparison-note')).toContainText('once this chat has a weekly estimate');
  const weekly={chatPercent:0.001,resetsAt:Math.floor(Date.now()/1000)+86400};
  await send({...weekly,comparison:{...comparison,rows:comparison.rows.map(r=>({...r,percent:0.001}))}});
  await expect(f.locator('#plans .current dd')).toHaveText('<0.01%');
  await send({...weekly,chatPercent:0,comparison:{...comparison,rows:comparison.rows.map(r=>({...r,percent:0}))}});
  await expect(f.locator('#plans dd')).toHaveText(['0%','0%','0%','0%']);
  await send(weekly);
  await expect(f.locator('#plans .plan')).toHaveCount(0);
  await expect(f.locator('#source')).toBeHidden();
  await expect(f.locator('#comparison-note')).toContainText('No comparison available');
  await send({...weekly,chatPercent:null,comparison});
  await expect(f.locator('#weekly')).toHaveText('—');
  await expect(f.locator('#plans')).toBeHidden();
  expect(await page.evaluate(()=>window.sent)).toEqual([]);
});

for (const [width,height,theme] of [[380,820,'light'],[380,820,'dark'],[320,600,'dark'],[620,780,'light']]) {
  test('layout and keyboard access '+width+' '+theme,async({page,panel})=>{
    const {frame:f,mount}=panel;
    await page.setViewportSize({width,height});
    await mount({theme});
    const state=(await panel.tool('usage_state'))._meta.toolbox;
    state.credits={uncached:3.5,cached:0.13,output:0.05,total:3.68,apiUSD:0.1472};
    state.weekly={chatPercent:0.006,resetsAt:Math.floor(Date.now()/1000)+86400};
    await page.evaluate(s=>window.sendState(s),state);
    await expect(f.locator('#weekly')).toHaveText('<0.01%');
    await expect(f.locator('#quota-note')).toContainText('Estimate for this chat');
    await expect(f.locator('#credits')).toHaveText('3.68');
    await expect(f.locator('#cost-note')).toContainText('Standard API equivalent ≈ $0.15');
    state.credits.apiUSD=null;
    await page.evaluate(s=>window.sendState(s),state);
    await expect(f.locator('#cost-note')).toContainText('equivalent unavailable');
    state.credits.apiUSD=0.1472;
    await page.evaluate(s=>window.sendState(s),state);
    await expect(f.locator('#cost-note')).toContainText('$0.15');
    const path=process.env.TOOLBOX_CAPTURE;
    if (path) await page.screenshot({path:join(path,'panel-'+width+'-'+theme+'.png')});
    const dimensions=async()=>f.locator('html').evaluate(el=>[el.scrollWidth-el.clientWidth,
      ...Array.from(el.querySelectorAll('main,header,section,footer')).map(n=>n.scrollWidth-n.clientWidth)]);
    expect(Math.max(...await dimensions())).toBe(0);
    await f.locator('#refresh').focus();
    await page.keyboard.press('Tab');
    await expect(f.locator('#explain')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(f.locator('#compare summary')).toBeFocused();
    await page.keyboard.press('Enter');
    state.weekly={...state.weekly,comparison,chatPercent:4.68};
    await page.evaluate(s=>window.sendState(s),state);
    await expect(f.locator('#plans dd')).toHaveText(['121.56%','21.93%','10.97%','4.68%']);
    await expect(f.locator('#plans .current dt')).toContainText('Pro 500');
    await expect(f.locator('#plans small')).toHaveText('Current');
    await expect(f.locator('#source')).toHaveText('ModelDial · Dec 2026');
    await expect(f.locator('#comparison-note')).toContainText('GPT-6.3 Astra');
    const full=await f.locator('#plans .plan').first().evaluate(row=>
      getComputedStyle(row,'::after').width===getComputedStyle(row,'::before').width);
    expect(full).toBe(true);
    expect(Math.max(...await dimensions())).toBe(0);
    if (path) await page.screenshot({path:join(path,'compare-'+width+'-'+theme+'.png')});
    await page.keyboard.press('Tab');
    await expect(f.locator('#rates summary')).toBeFocused();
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
