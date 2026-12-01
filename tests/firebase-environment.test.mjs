import assert from 'node:assert/strict';
import test from 'node:test';
import {firebaseConfig} from '../lib/firebase-config.ts';
import {readStudentServiceAccount, selectFirebaseWebConfig, validateStudentFirebaseTarget} from '../lib/firebase-environment.ts';

const projectId = 'gradeflow-staging-test';
const preview = {
  projectId,
  apiKey: 'AIza' + 'a'.repeat(35),
  authDomain: projectId + '.firebaseapp.com',
  appId: '1:1234567:web:abcdef',
};

test('preview requires an isolated web configuration and never falls back to production', () => {
  assert.deepEqual(selectFirebaseWebConfig('preview', preview), preview);
  for (const overrides of [
    {projectId: undefined}, {projectId: firebaseConfig.projectId}, {authDomain: firebaseConfig.authDomain},
    {apiKey: firebaseConfig.apiKey}, {appId: firebaseConfig.appId}, {projectId: 'demo-gradeflow'},
  ]) assert.throws(() => selectFirebaseWebConfig('preview', {...preview, ...overrides}));
  assert.throws(() => selectFirebaseWebConfig(undefined, {}));
  assert.deepEqual(selectFirebaseWebConfig('production', preview), firebaseConfig);
});

test('server only accepts the correct project for each hosted environment', () => {
  assert.equal(validateStudentFirebaseTarget('preview', projectId, projectId), projectId);
  assert.throws(() => validateStudentFirebaseTarget('preview', projectId, firebaseConfig.projectId));
  assert.throws(() => validateStudentFirebaseTarget('preview', firebaseConfig.projectId, firebaseConfig.projectId));
  assert.throws(() => validateStudentFirebaseTarget('production', projectId, projectId));
  const productionProject = firebaseConfig.projectId;
  assert.equal(validateStudentFirebaseTarget('production', productionProject, productionProject), productionProject);
  assert.throws(() => validateStudentFirebaseTarget('production', productionProject, productionProject, undefined, '127.0.0.1:8080'));
  assert.throws(() => validateStudentFirebaseTarget('preview', projectId, projectId, '127.0.0.1:9099'));
});

test('emulator accepts only the demo project and loopback addresses', () => {
  const web = selectFirebaseWebConfig('emulator', preview);
  assert.equal(web.projectId, 'demo-gradeflow');
  assert.equal(validateStudentFirebaseTarget('emulator', web.projectId, web.projectId, '127.0.0.1:9099', '127.0.0.1:8187'), web.projectId);
  assert.throws(() => validateStudentFirebaseTarget('emulator', web.projectId, web.projectId, 'example.invalid:9099', '127.0.0.1:8187'));
  assert.throws(() => validateStudentFirebaseTarget('emulator', projectId, projectId, '127.0.0.1:9099', '127.0.0.1:8187'));
});

test('staging service-account project and email domain must match', () => {
  const testAccount = {
    type: 'service_account', project_id: projectId,
    client_email: 'synthetic@' + projectId + '.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\nTEST-PLACEHOLDER',
  };
  assert.equal(readStudentServiceAccount(JSON.stringify(testAccount), projectId).projectId, projectId);
  assert.throws(() => readStudentServiceAccount(JSON.stringify({...testAccount, project_id: firebaseConfig.projectId}), projectId));
  assert.throws(() => readStudentServiceAccount(JSON.stringify({...testAccount, client_email: 'synthetic@example.invalid'}), projectId));
  assert.throws(() => readStudentServiceAccount(undefined, projectId));
});

test('Next build ignores supplied mode and requires explicit opt-in for production portal switches', async () => {
  const keys = [
    'VERCEL', 'VERCEL_ENV', 'NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE', 'STUDENT_PORTAL_PRODUCTION_ENABLED',
    'NEXT_PUBLIC_STUDENT_PORTAL_ENABLED', 'NEXT_PUBLIC_STUDENT_PORTAL_ADMIN_ENABLED',
  ];
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  try {
    process.env.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE = 'preview';
    process.env.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED = 'true';
    process.env.NEXT_PUBLIC_STUDENT_PORTAL_ADMIN_ENABLED = 'true';
    delete process.env.VERCEL;
    const local = (await import('../next.config.mjs?local')).default.env;
    assert.equal(local.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE, 'disabled');
    assert.equal(local.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED, 'false');

    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'production';
    delete process.env.STUDENT_PORTAL_PRODUCTION_ENABLED;
    const production = (await import('../next.config.mjs?production')).default.env;
    assert.equal(production.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE, 'production');
    assert.equal(production.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED, 'false');
    assert.equal(production.NEXT_PUBLIC_STUDENT_PORTAL_ADMIN_ENABLED, 'false');

    process.env.STUDENT_PORTAL_PRODUCTION_ENABLED = 'true';
    const enabledProduction = (await import('../next.config.mjs?enabled-production')).default.env;
    assert.equal(enabledProduction.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED, 'true');
    assert.equal(enabledProduction.NEXT_PUBLIC_STUDENT_PORTAL_ADMIN_ENABLED, 'true');

    process.env.VERCEL_ENV = 'preview';
    const staging = (await import('../next.config.mjs?preview')).default.env;
    assert.equal(staging.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE, 'preview');
    assert.equal(staging.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED, 'true');
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('academic pilot flags are never enabled in production or disabled mode', async () => {
  const flags=['NEXT_PUBLIC_CLASS_ATTENDANCE_PILOT','NEXT_PUBLIC_QUALITATIVE_ASSESSMENT_PILOT','NEXT_PUBLIC_TERM_BONUS_PILOT','NEXT_PUBLIC_GRADING_PROFILE_PILOT','NEXT_PUBLIC_ACADEMIC_RECOVERY_PILOT'];
  const keys=['VERCEL','VERCEL_ENV','NODE_ENV','NEXT_PUBLIC_STUDENT_PORTAL_DEMO_EMULATORS',...flags];
  const previous=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
  try {
    for(const key of flags)process.env[key]='true';
    process.env.VERCEL='1';process.env.VERCEL_ENV='production';
    const production=(await import('../next.config.mjs?academic-production')).default.env;
    for(const key of flags)assert.equal(production[key],'false',key);
    process.env.VERCEL_ENV='preview';
    const preview=(await import('../next.config.mjs?academic-preview')).default.env;
    for(const key of flags)assert.equal(preview[key],'true',key);
    for(const key of flags)delete process.env[key];
    const closed=(await import('../next.config.mjs?academic-preview-closed')).default.env;
    for(const key of flags)assert.equal(closed[key],'false',key);
    for(const key of flags)process.env[key]='true';
    delete process.env.VERCEL;delete process.env.NEXT_PUBLIC_STUDENT_PORTAL_DEMO_EMULATORS;
    const disabled=(await import('../next.config.mjs?academic-disabled')).default.env;
    for(const key of flags)assert.equal(disabled[key],'false',key);
    process.env.NODE_ENV='development';process.env.NEXT_PUBLIC_STUDENT_PORTAL_DEMO_EMULATORS='true';
    const emulator=(await import('../next.config.mjs?academic-emulator')).default.env;
    assert.equal(emulator.NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE,'emulator');
    for(const key of flags)assert.equal(emulator[key],'true',key);
  } finally {
    for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}
  }
});

import {stagingDemoReady} from '../lib/staging-demo-gate.ts';
test('hosted demo requires isolated preview configuration and explicitly disabled write pilots',()=>{
 const flags=['NEXT_PUBLIC_CLASS_ATTENDANCE_PILOT','NEXT_PUBLIC_QUALITATIVE_ASSESSMENT_PILOT','NEXT_PUBLIC_TERM_BONUS_PILOT','NEXT_PUBLIC_GRADING_PROFILE_PILOT','NEXT_PUBLIC_ACADEMIC_RECOVERY_PILOT','NEXT_PUBLIC_STUDENT_PORTAL_ENABLED','NEXT_PUBLIC_STUDENT_PORTAL_ADMIN_ENABLED','STUDENT_PORTAL_SERVER_ENABLED','STUDENT_PORTAL_PRODUCTION_ENABLED'];
 const env={VERCEL:'1',VERCEL_ENV:'preview',NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE:'preview',GRADEFLOW_ACADEMIC_UI_DEMO:'true',NEXT_PUBLIC_STAGING_FIREBASE_PROJECT_ID:projectId,NEXT_PUBLIC_STAGING_FIREBASE_API_KEY:preview.apiKey,NEXT_PUBLIC_STAGING_FIREBASE_AUTH_DOMAIN:preview.authDomain,NEXT_PUBLIC_STAGING_FIREBASE_APP_ID:preview.appId,...Object.fromEntries(flags.map(k=>[k,'false']))};
 assert.equal(stagingDemoReady(env),true);
 for(const patch of [{VERCEL:undefined},{VERCEL_ENV:'production'},{VERCEL_ENV:'development'},{NEXT_PUBLIC_GRADEFLOW_FIREBASE_MODE:'disabled'},{GRADEFLOW_ACADEMIC_UI_DEMO:undefined},{NEXT_PUBLIC_STAGING_FIREBASE_PROJECT_ID:undefined},{NEXT_PUBLIC_STAGING_FIREBASE_PROJECT_ID:firebaseConfig.projectId},{NEXT_PUBLIC_STAGING_FIREBASE_API_KEY:firebaseConfig.apiKey},{NEXT_PUBLIC_STAGING_FIREBASE_AUTH_DOMAIN:firebaseConfig.authDomain},{NEXT_PUBLIC_STAGING_FIREBASE_APP_ID:firebaseConfig.appId},...flags.flatMap(k=>[{[k]:'true'},{[k]:undefined},{[k]:'invalid'}])])assert.equal(stagingDemoReady({...env,...patch}),false,JSON.stringify(Object.keys(patch)));
});
