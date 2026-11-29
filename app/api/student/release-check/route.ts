import {cert, getApps, initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {readStudentServiceAccount, validateStudentFirebaseTarget} from '../../../../lib/firebase-environment';
import {firebaseMode, firebaseWebConfig} from '../../../../lib/firebase-target';
import {authorizeStudentAdmin} from '../../../../lib/student-admin-authorization';

export const runtime = 'nodejs';

const project = 'gradeflow-next';
const appName = 'student-release-check';
const headers = {'Cache-Control': 'no-store'};

function empty(status: number) {
  return new Response(null, {status, headers});
}

export async function POST(request: Request) {
  const deploymentId = process.env.VERCEL_DEPLOYMENT_ID;
  const commit = process.env.VERCEL_GIT_COMMIT_SHA;
  const deploymentHost = process.env.VERCEL_URL;
  // Supply the independently verified identity only to the staged build.
  const expectedAccount = process.env.STUDENT_RELEASE_CHECK_SERVICE_ACCOUNT_EMAIL;
  if (process.env.VERCEL !== '1' || process.env.VERCEL_ENV !== 'production' ||
      firebaseMode !== 'production' || !deploymentId || !commit || !/^[a-f0-9]{40}$/.test(commit) ||
      !deploymentHost || request.headers.get('host') !== deploymentHost ||
      !expectedAccount ||
      process.env.STUDENT_PORTAL_PRODUCTION_ENABLED !== 'false' ||
      process.env.STUDENT_PORTAL_SERVER_ENABLED !== 'false' ||
      process.env.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED !== 'false' ||
      process.env.NEXT_PUBLIC_STUDENT_PORTAL_ADMIN_ENABLED !== 'false') {
    return empty(404);
  }

  const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return empty(401);

  let authorized = false;
  try {
    const projectId = validateStudentFirebaseTarget(
      firebaseMode, firebaseWebConfig().projectId, process.env.STUDENT_PORTAL_PROJECT_ID,
      process.env.FIREBASE_AUTH_EMULATOR_HOST, process.env.FIRESTORE_EMULATOR_HOST,
    );
    if (projectId !== project) return empty(503);

    const account = readStudentServiceAccount(process.env.PRODUCTION_FIREBASE_ADMIN_CREDENTIALS_JSON, projectId);
    if (account.clientEmail !== expectedAccount) return empty(503);

    const app = getApps().find(candidate => candidate.name === appName) ??
      initializeApp({credential: cert(account), projectId}, appName);
    authorized = Boolean(await authorizeStudentAdmin(getAuth(app), token));
    if (!authorized) return empty(403);

    const db = getFirestore(app);
    const [snapshot] = await db.getAll(db.doc('portalConfig/student'), {fieldMask: ['enabled']});
    const ok = snapshot?.exists === true && snapshot.get('enabled') === false;
    return Response.json({deploymentId, commit, ok}, {status: ok ? 200 : 503, headers});
  } catch {
    return authorized
      ? Response.json({deploymentId, commit, ok: false}, {status: 503, headers})
      : empty(503);
  }
}
