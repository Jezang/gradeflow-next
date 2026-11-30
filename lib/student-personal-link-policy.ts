import {staffGradeLookupEnabled,staffTrialEnabled} from './student-staff-results.ts';
export function personalScoreLinksEnabled(env:NodeJS.ProcessEnv){
 return staffTrialEnabled(env)||(env.VERCEL_ENV==='production'&&staffGradeLookupEnabled(env)&&env.STUDENT_VIEWING_WINDOW_PRODUCTION_ENABLED==='true'&&env.STUDENT_PERSONAL_LINK_PRODUCTION_ENABLED==='true');
}
