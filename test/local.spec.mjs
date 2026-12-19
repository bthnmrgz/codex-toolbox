import {test,expect} from '@playwright/test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startPanel} from '../scripts/local-panel.mjs';
import {rollout} from './fixtures.mjs';
test('local usage panel requires its own origin and session key and locks the counter to one thread',async({page})=>{
  const home=mkdtempSync(join(tmpdir(),'toolbox-local-test-'));
  const threadId='01a12345-6789-7abc-9abc-111111111111';
  rollout(home,threadId,9204);
  const server=await startPanel({home,threadId});
  try {
    const {origin,hash}=new URL(server.url);
    const post=(key,site=origin,args={},name='toolbox_state')=>fetch(origin+'/tool',{
      method:'POST',headers:{Authorization:'Bearer '+key,Origin:site,'Content-Type':'application/json'},
      body:JSON.stringify({name,args})
    });
    expect((await post('other')).status).toBe(403);
    expect((await post(hash.slice(1),'https://example.org')).status).toBe(403);
    expect((await post(hash.slice(1),origin,{threadId:'other'})).status).toBe(400);
    expect((await post(hash.slice(1),origin,{},'tools/list')).status).toBe(400);
    await page.goto(server.url);
    const f=page.frameLocator('iframe');
    await expect(f.locator('#total')).toHaveText('110,448');
    expect(page.url()).toBe(origin+'/');
    await expect(f.getByRole('button')).toHaveCount(1);
    await expect(f.locator('#explain')).toBeHidden();
    await page.reload();
    await expect(f.locator('#total')).toHaveText('110,448');
    await page.emulateMedia({colorScheme:'dark'});
    await expect(f.locator('html')).toHaveCSS('color-scheme','dark');
  } finally {
    await server.stop();
    rmSync(home,{recursive:true,force:true});
  }
});
