import {Compute, GoogleAuth} from 'google-auth-library';
import {cloudRunQaRuntime} from './hosting-environment.mjs';
import {createStudentCloudClients} from './student-staging-oidc.ts';

export function cloudRunCredentialConfig(env: NodeJS.ProcessEnv, projectId: string) {
  const serviceAccountId = env.GRADEFLOW_CLOUD_RUN_SERVICE_ACCOUNT;
  const account = /^([a-z][a-z0-9-]{4,28}[a-z0-9])@(.+)\.iam\.gserviceaccount\.com$/.exec(serviceAccountId ?? '');
  if (!cloudRunQaRuntime(env) || env.STUDENT_PORTAL_PROJECT_ID !== projectId ||
      !serviceAccountId || account?.[2] !== projectId ||
      env.GOOGLE_APPLICATION_CREDENTIALS !== undefined ||
      env.STAGING_FIREBASE_ADMIN_CREDENTIALS_JSON !== undefined ||
      env.PRODUCTION_FIREBASE_ADMIN_CREDENTIALS_JSON !== undefined ||
      env.GCE_METADATA_HOST !== undefined || env.GCE_METADATA_IP !== undefined) {
    throw Error('Invalid Cloud Run QA credential configuration');
  }
  return {serviceAccountId};
}

export function createCloudRunStudentClients(env: NodeJS.ProcessEnv, projectId: string) {
  const {serviceAccountId} = cloudRunCredentialConfig(env, projectId);
  const scopes = ['https://www.googleapis.com/auth/cloud-platform'];
  const authClient = new Compute({scopes});
  const auth = new GoogleAuth({authClient, projectId, scopes});
  return {...createStudentCloudClients(projectId, auth), serviceAccountId};
}
