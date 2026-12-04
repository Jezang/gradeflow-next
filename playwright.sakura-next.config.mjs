import {defineConfig,devices} from '@playwright/test';
export default defineConfig({
 testDir:'./tests',testMatch:'sakura-life-next.spec.mjs',workers:1,retries:0,timeout:120000,
 use:{baseURL:'http://127.0.0.1:3000',trace:'off',screenshot:'off',video:'off',serviceWorkers:'block'},
 projects:[{name:'android-chromium',use:{...devices['Pixel 7'],browserName:'chromium'}},{name:'ios-webkit',use:{...devices['iPhone 13'],browserName:'webkit'}}],
 webServer:{command:'npm run dev -- --hostname 127.0.0.1 --port 3000',url:'http://127.0.0.1:3000/local/sakura-life-rehearsal',timeout:180000,reuseExistingServer:false,env:{NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE:'disabled',NEXT_PUBLIC_STUDENT_PORTAL_DEMO_EMULATORS:'false',GRADEFLOW_LOCAL_SAKURA_REHEARSAL:'true'}}
});
