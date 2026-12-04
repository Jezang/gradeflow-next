import {defineConfig,devices} from '@playwright/test';
// This is a local HTTP simulation, not a Vercel deployment or real Firebase project.
const scenario=process.env.GF_HOSTED_GATE_SCENARIO;
if(!['valid-preview','missing-config','production-mode','write-pilot','student-portal','local-opt-in-off'].includes(scenario))throw Error('Explicit gate scenario required');
const localOptInOff=scenario==='local-opt-in-off';
const allowed=scenario==='valid-preview';
export default defineConfig({
 testDir:'./tests',testMatch:'hosted-gate.spec.mjs',workers:1,retries:0,timeout:90000,
 use:{baseURL:'http://127.0.0.1:3011',trace:'off',screenshot:'off',video:'off',serviceWorkers:'block'},
 projects:allowed?[{name:'android-chromium',use:{...devices['Pixel 7'],browserName:'chromium'}},{name:'ios-webkit',use:{...devices['iPhone 13'],browserName:'webkit'}}]:[{name:'closed-gate',use:{browserName:'chromium'}}],
 webServer:{command:'npm run dev -- --hostname 127.0.0.1 --port 3011',port:3011,timeout:120000,reuseExistingServer:false,
 env:{VERCEL:localOptInOff?'':'1',VERCEL_ENV:localOptInOff?'':scenario==='production-mode'?'production':'preview',
 GRADEFLOW_LOCAL_SAKURA_REHEARSAL:localOptInOff?'false':'true',
 NEXT_PUBLIC_STUDENT_PORTAL_DEMO_EMULATORS:'false',
 NEXT_TELEMETRY_DISABLED:'1',GRADEFLOW_ACADEMIC_UI_DEMO:'true',GRADEFLOW_LOCAL_MOBILE_REHEARSAL:'false',
 NEXT_PUBLIC_STAGING_FIREBASE_PROJECT_ID:scenario==='missing-config'?'':'gradeflow-staging-test',
 NEXT_PUBLIC_STAGING_FIREBASE_API_KEY:'AIza'+'a'.repeat(35),NEXT_PUBLIC_STAGING_FIREBASE_AUTH_DOMAIN:'gradeflow-staging-test.firebaseapp.com',
 NEXT_PUBLIC_STAGING_FIREBASE_APP_ID:'1:1234567:web:abcdef',
 NEXT_PUBLIC_CLASS_ATTENDANCE_PILOT:scenario==='write-pilot'?'true':'false',
 NEXT_PUBLIC_QUALITATIVE_ASSESSMENT_PILOT:'false',NEXT_PUBLIC_TERM_BONUS_PILOT:'false',NEXT_PUBLIC_GRADING_PROFILE_PILOT:'false',NEXT_PUBLIC_ACADEMIC_RECOVERY_PILOT:'false',
 NEXT_PUBLIC_STUDENT_PORTAL_ENABLED:scenario==='student-portal'?'true':'false',NEXT_PUBLIC_STUDENT_PORTAL_ADMIN_ENABLED:'false',STUDENT_PORTAL_SERVER_ENABLED:'false',STUDENT_PORTAL_PRODUCTION_ENABLED:'false'}
 }});
