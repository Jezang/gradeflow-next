export function cloudRunQaProject(env) {
  const project = env.GRADEFLOW_CLOUD_RUN_QA_PROJECT_ID;
  if (env.GRADEFLOW_HOST !== 'cloud-run' || env.VERCEL === '1' || !project ||
      !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) || project.startsWith('demo-') ||
      project === 'gradeflow-next' || project === 'radeflow-next-staging') return undefined;
  return project;
}

export function cloudRunQaRuntime(env) {
  const project = cloudRunQaProject(env);
  return Boolean(project && env.K_SERVICE && env.K_REVISION &&
    env.STUDENT_PORTAL_PROJECT_ID === project);
}

export function firebaseHostingMode(env) {
  if (env.VERCEL === '1') {
    if (env.VERCEL_ENV === 'preview' || env.VERCEL_ENV === 'production') return env.VERCEL_ENV;
    return 'disabled';
  }
  if (env.GRADEFLOW_HOST === 'cloud-run') {
    const project = cloudRunQaProject(env);
    return project && project === env.NEXT_PUBLIC_STAGING_FIREBASE_PROJECT_ID ? 'preview' : 'disabled';
  }
  if (env.NODE_ENV === 'development' && env.NEXT_PUBLIC_STUDENT_PORTAL_DEMO_EMULATORS === 'true') return 'emulator';
  return 'disabled';
}
