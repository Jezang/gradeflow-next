import {cloudRunQaProject, firebaseHostingMode} from './lib/hosting-environment.mjs';

const mode = firebaseHostingMode(process.env);
const cloudRunBuild = process.env.GRADEFLOW_HOST === 'cloud-run' && process.env.VERCEL !== '1';

const studentPortalAllowed = mode === 'preview' || mode === 'emulator' ||
  (mode === 'production' && process.env.STUDENT_PORTAL_PRODUCTION_ENABLED === 'true');

export default {
  ...(cloudRunBuild ? {output: 'standalone'} : {}),
  async headers(){return [{source:'/student/link',headers:[{key:'Referrer-Policy',value:'no-referrer'},{key:'Cache-Control',value:'no-store'},{key:'X-Robots-Tag',value:'noindex, nofollow'}]}]},
  env: {
    NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE: mode,
    NEXT_PUBLIC_GRADEFLOW_CLOUD_RUN_QA_PROJECT_ID: cloudRunBuild && mode === 'preview' ? cloudRunQaProject(process.env) : '',
    NEXT_PUBLIC_ZIPGRADE_STAGING_WRITE: (mode === 'preview' || mode === 'emulator') && process.env.ZIPGRADE_STAGING_WRITE_ENABLED === 'true' ? 'true' : 'false',
    NEXT_PUBLIC_MULTI_CLASS_METADATA_ENABLED: mode === 'preview' || mode === 'emulator' ||
      (mode === 'production' && process.env.MULTI_CLASS_METADATA_PRODUCTION_ENABLED === 'true')
      ? 'true' : 'false',
    // Deferred: keep timed private grade codes out of this release, including preview.
    NEXT_PUBLIC_STUDENT_GRADE_CODE_ENABLED: 'false',
    NEXT_PUBLIC_STUDENT_SCHOOL_GOOGLE_ENABLED: mode === 'preview' || (mode === 'production' &&
      process.env.STUDENT_STAFF_LOOKUP_PRODUCTION_ENABLED === 'true' &&
      process.env.STUDENT_VIEWING_WINDOW_PRODUCTION_ENABLED === 'true' &&
      process.env.STUDENT_SCHOOL_GOOGLE_PRODUCTION_ENABLED === 'true') ? 'true' : 'false',
    NEXT_PUBLIC_STUDENT_VIEWING_WINDOW_ENABLED: mode === 'preview' || (mode === 'production' && process.env.STUDENT_STAFF_LOOKUP_PRODUCTION_ENABLED === 'true' && process.env.STUDENT_VIEWING_WINDOW_PRODUCTION_ENABLED === 'true') ? 'true' : 'false',
    NEXT_PUBLIC_GROUPED_WORK_ARCHIVE_ENABLED: (studentPortalAllowed || (mode === 'production' && process.env.STUDENT_STAFF_LOOKUP_PRODUCTION_ENABLED === 'true')) &&
      process.env.GROUPED_WORK_ARCHIVE_ENABLED === 'true' ? 'true' : 'false',
    NEXT_PUBLIC_STAFF_GRADE_LOOKUP_ENABLED: mode === 'production' &&
      process.env.STUDENT_STAFF_LOOKUP_PRODUCTION_ENABLED === 'true' ? 'true' : 'false',
    NEXT_PUBLIC_STUDENT_PORTAL_ENABLED: studentPortalAllowed &&
      process.env.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED === 'true' ? 'true' : 'false',
    NEXT_PUBLIC_STUDENT_PORTAL_ADMIN_ENABLED: studentPortalAllowed &&
      process.env.NEXT_PUBLIC_STUDENT_PORTAL_ADMIN_ENABLED === 'true' ? 'true' : 'false',
  },
};
