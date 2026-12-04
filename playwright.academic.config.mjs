import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./tests',testMatch:'academic-browser.spec.mjs',workers:1,retries:0,timeout:120000,
 use:{browserName:'chromium',baseURL:'http://127.0.0.1:3000',trace:'off',screenshot:'off',video:'off',serviceWorkers:'block'},
 webServer:{command:'npm run dev -- --hostname 127.0.0.1 --port 3000',url:'http://127.0.0.1:3000/local/academic-rehearsal',timeout:120000,reuseExistingServer:false,
 env:{VERCEL:'0',NEXT_PUBLIC_STUDENT_PORTAL_DEMO_EMULATORS:'true',GRADEFLOW_LOCAL_ACADEMIC_REHEARSAL:'true',NEXT_PUBLIC_QUALITATIVE_ASSESSMENT_PILOT:'true',NEXT_PUBLIC_TERM_BONUS_PILOT:'true',NEXT_PUBLIC_GRADING_PROFILE_PILOT:'true',NEXT_PUBLIC_CLASS_ATTENDANCE_PILOT:'false',NEXT_PUBLIC_ACADEMIC_RECOVERY_PILOT:'false'}},
});
