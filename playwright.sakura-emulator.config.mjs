import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
 testDir:'./tests',testMatch:'sakura-life-emulator-browser.spec.mjs',workers:1,retries:0,timeout:120000,
 use:{trace:'off',screenshot:'off',video:'off',serviceWorkers:'block'},
 projects:[
 {name:'android-chromium',use:{...devices['Pixel 7'],browserName:'chromium'}},
 {name:'ios-webkit',use:{...devices['iPhone 13'],browserName:'webkit'}}
 ]
});
