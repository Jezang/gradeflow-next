import {readFileSync} from 'node:fs';
import {cert, getApps, initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {readStudentServiceAccount, validateStudentFirebaseTarget} from './firebase-environment';
import {firebaseMode, firebaseWebConfig} from './firebase-target';

export function studentServerEnabled() {
  return process.env.STUDENT_PORTAL_SERVER_ENABLED === 'true' && (
    (firebaseMode === 'preview' && process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'preview') ||
    (firebaseMode === 'production' && process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'production' &&
      process.env.STUDENT_PORTAL_PRODUCTION_ENABLED === 'true') ||
    (firebaseMode === 'emulator' && process.env.NODE_ENV === 'development' && process.env.VERCEL !== '1')
  );
}

export function studentAdminServices() {
  if (!studentServerEnabled()) throw Error('Student server disabled');

  let stage = 'target';
  try {
    return initializeStudentAdminServices(next => { stage = next; });
  } catch (error) {
    if (process.env.VERCEL_ENV === 'preview') {
      const message = error instanceof Error ? error.message : '';
      const reason = message === 'Missing student Firebase credentials' ? 'invalid-or-missing-json'
        : message === 'Student Firebase credentials must match the configured project' ? 'invalid-service-account-fields'
        : undefined;
      console.warn('student-admin initialization unavailable', {stage, ...(reason ? {reason} : {})});
    }
    throw error;
  }
}

function initializeStudentAdminServices(setStage: (stage: string) => void) {
  const projectId = validateStudentFirebaseTarget(
    firebaseMode, firebaseWebConfig().projectId, process.env.STUDENT_PORTAL_PROJECT_ID,
    process.env.FIREBASE_AUTH_EMULATOR_HOST, process.env.FIRESTORE_EMULATOR_HOST,
  );
  let account: string | undefined;
  if (firebaseMode === 'production') {
    account = process.env.PRODUCTION_FIREBASE_ADMIN_CREDENTIALS_JSON;
  } else if (firebaseMode === 'preview') {
    account = process.env.STAGING_FIREBASE_ADMIN_CREDENTIALS_JSON;
  } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    account = readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8');
  }
  setStage('service-account-json');
  const serviceAccount = readStudentServiceAccount(account, projectId);
  setStage('service-account-certificate');
  const credential = cert(serviceAccount);
  setStage('firebase-app');
  const name = 'gradeflow-student-server';
  const app = getApps().find(candidate => candidate.name === name) ?? initializeApp({credential, projectId}, name);
  if (app.options.projectId !== projectId) throw Error('Student Firebase project mismatch');
  return {auth: getAuth(app), db: getFirestore(app)};
}
