const vercelEnvironment = process.env.VERCEL === '1' ? process.env.VERCEL_ENV : undefined;
const mode = vercelEnvironment === 'preview' ? 'preview'
  : vercelEnvironment === 'production' ? 'production'
  : process.env.VERCEL !== '1' && process.env.NODE_ENV === 'development' &&
      process.env.NEXT_PUBLIC_STUDENT_PORTAL_DEMO_EMULATORS === 'true' ? 'emulator'
  : 'disabled';

const studentPortalAllowed = mode === 'preview' || mode === 'emulator' ||
  (mode === 'production' && process.env.STUDENT_PORTAL_PRODUCTION_ENABLED === 'true');

const academicPilotAllowed = mode === 'preview' || mode === 'emulator';
const pilot = key => academicPilotAllowed && process.env[key] === 'true' ? 'true' : 'false';

export default {
  async headers(){return [{source:'/student/link',headers:[{key:'Referrer-Policy',value:'no-referrer'},{key:'Cache-Control',value:'no-store'},{key:'X-Robots-Tag',value:'noindex, nofollow'}]}]},
  env: {
    NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE: mode,
    // Academic persistence and recovery are explicitly opt-in and never enabled in Production.
    NEXT_PUBLIC_CLASS_ATTENDANCE_PILOT: pilot('NEXT_PUBLIC_CLASS_ATTENDANCE_PILOT'),
    NEXT_PUBLIC_QUALITATIVE_ASSESSMENT_PILOT: pilot('NEXT_PUBLIC_QUALITATIVE_ASSESSMENT_PILOT'),
    NEXT_PUBLIC_TERM_BONUS_PILOT: pilot('NEXT_PUBLIC_TERM_BONUS_PILOT'),
    NEXT_PUBLIC_GRADING_PROFILE_PILOT: pilot('NEXT_PUBLIC_GRADING_PROFILE_PILOT'),
    NEXT_PUBLIC_ACADEMIC_RECOVERY_PILOT: pilot('NEXT_PUBLIC_ACADEMIC_RECOVERY_PILOT'),
    NEXT_PUBLIC_MULTI_CLASS_METADATA_ENABLED: mode === 'preview' || mode === 'emulator' ||
      (mode === 'production' && process.env.MULTI_CLASS_METADATA_PRODUCTION_ENABLED === 'true')
      ? 'true' : 'false',
    // Deferred: keep timed private grade codes out of this release, including preview.
    NEXT_PUBLIC_STUDENT_GRADE_CODE_ENABLED: 'false',
    NEXT_PUBLIC_STUDENT_SCHOOL_GOOGLE_ENABLED: mode === 'preview' || (mode === 'production' && process.env.STUDENT_STAFF_LOOKUP_PRODUCTION_ENABLED === 'true' && process.env.STUDENT_VIEWING_WINDOW_PRODUCTION_ENABLED === 'true' && process.env.STUDENT_SCHOOL_GOOGLE_PRODUCTION_ENABLED === 'true') ? 'true' : 'false',
    NEXT_PUBLIC_STUDENT_PERSONAL_LINK_ENABLED: mode === 'preview' || (mode === 'production' && process.env.STUDENT_STAFF_LOOKUP_PRODUCTION_ENABLED === 'true' && process.env.STUDENT_VIEWING_WINDOW_PRODUCTION_ENABLED === 'true' && process.env.STUDENT_PERSONAL_LINK_PRODUCTION_ENABLED === 'true') ? 'true' : 'false',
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
