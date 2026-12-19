import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir:'test',
  testMatch:'**/*.spec.mjs',
  timeout:25000,
  workers:1,
  use:{headless:true, channel:process.env.TOOLBOX_BROWSER || 'chrome',
    viewport:{width:380,height:820},colorScheme:'light',locale:'tr-TR'},
  reporter:'line'
});
