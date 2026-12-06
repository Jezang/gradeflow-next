import assert from 'node:assert/strict';
import test from 'node:test';
import {cloudRunQaRuntime, firebaseHostingMode} from '../lib/hosting-environment.mjs';
import {cloudRunCredentialConfig} from '../lib/student-cloud-run-adc.ts';

const project = 'gradeflow-next-fixture-qa';
const build = {
  GRADEFLOW_HOST: 'cloud-run',
  GRADEFLOW_CLOUD_RUN_QA_PROJECT_ID: project,
  NEXT_PUBLIC_STAGING_FIREBASE_PROJECT_ID: project,
};
const runtime = {
  ...build, K_SERVICE: 'gradeflow-fixture', K_REVISION: 'gradeflow-fixture-001',
  STUDENT_PORTAL_PROJECT_ID: project,
  GRADEFLOW_CLOUD_RUN_SERVICE_ACCOUNT: 'student-runtime@' + project + '.iam.gserviceaccount.com',
};

test('keeps existing Vercel and local mode selection', () => {
  for (const mode of ['preview', 'production']) {
    assert.equal(firebaseHostingMode({...build, VERCEL: '1', VERCEL_ENV: mode}), mode);
  }
  assert.equal(firebaseHostingMode({VERCEL: '1', VERCEL_ENV: 'development'}), 'disabled');
  assert.equal(firebaseHostingMode({NODE_ENV: 'development', NEXT_PUBLIC_STUDENT_PORTAL_DEMO_EMULATORS: 'true'}), 'emulator');
  assert.equal(firebaseHostingMode({}), 'disabled');
});

test('Cloud Run builds select only the declared isolated QA project', () => {
  assert.equal(firebaseHostingMode(build), 'preview');
  for (const invalid of [undefined, 'gradeflow-next', 'radeflow-next-staging', 'demo-gradeflow', 'another-qa-project']) {
    assert.equal(firebaseHostingMode({...build, GRADEFLOW_CLOUD_RUN_QA_PROJECT_ID: invalid}), 'disabled');
  }
  assert.equal(cloudRunQaRuntime(build), false);
  assert.equal(cloudRunQaRuntime(runtime), true);
  assert.equal(cloudRunQaRuntime({...runtime, STUDENT_PORTAL_PROJECT_ID: 'gradeflow-next'}), false);
});

test('Cloud Run credential selection rejects keys, metadata overrides and cross-project identities', () => {
  assert.deepEqual(cloudRunCredentialConfig(runtime, project), {serviceAccountId: runtime.GRADEFLOW_CLOUD_RUN_SERVICE_ACCOUNT});
  for (const key of ['GOOGLE_APPLICATION_CREDENTIALS', 'STAGING_FIREBASE_ADMIN_CREDENTIALS_JSON',
    'PRODUCTION_FIREBASE_ADMIN_CREDENTIALS_JSON', 'GCE_METADATA_HOST', 'GCE_METADATA_IP']) {
    assert.throws(() => cloudRunCredentialConfig({...runtime, [key]: 'synthetic'}, project), /Invalid Cloud Run/);
  }
  assert.throws(() => cloudRunCredentialConfig(runtime, 'gradeflow-next'), /Invalid Cloud Run/);
  assert.throws(() => cloudRunCredentialConfig({...runtime, GRADEFLOW_CLOUD_RUN_SERVICE_ACCOUNT:
    'student-runtime@gradeflow-next.iam.gserviceaccount.com'}, project), /Invalid Cloud Run/);
});
