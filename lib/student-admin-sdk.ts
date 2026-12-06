import {readFileSync} from 'node:fs';
import {headers} from 'next/headers';
import {cert, getApps, initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {readStudentServiceAccount, validateStudentFirebaseTarget} from './firebase-environment';
import {firebaseMode, firebaseWebConfig} from './firebase-target';
import {staffGradeLookupEnabled} from './student-staff-results';
import {cloudRunQaRuntime} from './hosting-environment.mjs';
import {createCloudRunStudentClients} from './student-cloud-run-adc';
import {createStagingOidcClients} from './student-staging-oidc';
import {createProductionVercelOidcClients} from './student-production-vercel-oidc';

export function studentServerEnabled() {
  return process.env.STUDENT_PORTAL_SERVER_ENABLED === 'true' && (
    (firebaseMode === 'preview' && ((process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'preview') || cloudRunQaRuntime(process.env))) ||
    (firebaseMode === 'production' && process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'production' &&
      process.env.STUDENT_PORTAL_PRODUCTION_ENABLED === 'true') ||
    (firebaseMode === 'emulator' && process.env.NODE_ENV === 'development' && process.env.VERCEL !== '1')
  );
}

export function studentAdminServices() {
  if (!studentServerEnabled()) throw Error('Student server disabled');
  return configuredStudentServices();
}

export function staffGradeAdminServices() {
  if (!staffGradeLookupEnabled(process.env) || (firebaseMode !== 'preview' && firebaseMode !== 'production')) throw Error('Staff grade lookup disabled');
  return configuredStudentServices();
}

let keylessServices: {auth:ReturnType<typeof getAuth>;db:ReturnType<typeof getFirestore>}|undefined;

function configuredStudentServices() {
  if (process.env.PRODUCTION_FIREBASE_AUTH_MODE === 'oidc' &&
      (firebaseMode !== 'production' || process.env.VERCEL !== '1' || process.env.VERCEL_ENV !== 'production')) {
    throw Error('Production OIDC mode is only valid in Vercel Production');
  }
  const projectId = validateStudentFirebaseTarget(
    firebaseMode, firebaseWebConfig().projectId, process.env.STUDENT_PORTAL_PROJECT_ID,
    process.env.FIREBASE_AUTH_EMULATOR_HOST, process.env.FIRESTORE_EMULATOR_HOST,
  );
  if (firebaseMode === 'preview' && process.env.GRADEFLOW_HOST === 'cloud-run' && process.env.VERCEL !== '1') {
    if (!keylessServices) {
      const {credential, db, serviceAccountId} = createCloudRunStudentClients(process.env, projectId);
      const app = initializeApp({credential, projectId, serviceAccountId}, 'gradeflow-cloud-run-qa');
      keylessServices = {auth: getAuth(app), db};
    }
    if (keylessServices.auth.app.options.projectId !== projectId) throw Error('Student Firebase project mismatch');
    return keylessServices;
  }
  if (firebaseMode === 'preview' && process.env.STAGING_FIREBASE_AUTH_MODE === 'oidc') {
    if (!keylessServices) {
      const {credential,db,serviceAccountId} = createStagingOidcClients(projectId, process.env, async () => {
        const token = (await headers()).get('x-vercel-oidc-token');
        if (!token) throw Error('Vercel Runtime OIDC token unavailable');
        return token;
      });
      const app = initializeApp({credential,projectId,serviceAccountId},'gradeflow-staging-oidc');
      keylessServices = {auth:getAuth(app),db};
    }
    if (keylessServices.auth.app.options.projectId !== projectId) throw Error('Student Firebase project mismatch');
    return keylessServices;
  }
  if (firebaseMode === 'preview' && process.env.STAGING_FIREBASE_AUTH_MODE &&
      process.env.STAGING_FIREBASE_AUTH_MODE !== 'certificate') throw Error('Unknown Staging credential mode');

  if (firebaseMode === 'production' && process.env.PRODUCTION_FIREBASE_AUTH_MODE === 'oidc') {
    if (!keylessServices) {
      const {credential,db,serviceAccountId}=createProductionVercelOidcClients(projectId,process.env,async()=>{
        const token=(await headers()).get('x-vercel-oidc-token');
        if (!token) throw Error('Vercel Runtime OIDC token unavailable');
        return token;
      });
      const app=initializeApp({credential,projectId,serviceAccountId},'gradeflow-production-oidc');
      keylessServices={auth:getAuth(app),db};
    }
    if (keylessServices.auth.app.options.projectId!==projectId) throw Error('Student Firebase project mismatch');
    return keylessServices;
  }
  if (firebaseMode === 'production' && process.env.PRODUCTION_FIREBASE_AUTH_MODE &&
      process.env.PRODUCTION_FIREBASE_AUTH_MODE !== 'certificate') throw Error('Unknown Production credential mode');

  let account: string | undefined;
  if (firebaseMode === 'production') {
    account = process.env.PRODUCTION_FIREBASE_ADMIN_CREDENTIALS_JSON;
  } else if (firebaseMode === 'preview') {
    account = process.env.STAGING_FIREBASE_ADMIN_CREDENTIALS_JSON;
  } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    account = readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8');
  }
  const credential = cert(readStudentServiceAccount(account, projectId));
  const name = 'gradeflow-student-server';
  const app = getApps().find(candidate => candidate.name === name) ?? initializeApp({credential, projectId}, name);
  if (app.options.projectId !== projectId) throw Error('Student Firebase project mismatch');
  return {auth: getAuth(app), db: getFirestore(app)};
}
