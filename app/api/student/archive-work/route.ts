import {studentAdminServices, studentServerEnabled, staffGradeAdminServices} from '../../../../lib/student-admin-sdk';
import {staffGradeLookupEnabled} from '../../../../lib/student-staff-results';
import {StudentSyncForbidden} from '../../../../lib/student-auto-sync';
import {archiveGroupedWork} from '../../../../lib/student-archive-work';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  const productionStaff = process.env.VERCEL_ENV === 'production' && staffGradeLookupEnabled(process.env);
  if ((!studentServerEnabled() && !productionStaff) || process.env.GROUPED_WORK_ARCHIVE_ENABLED !== 'true') return new Response(null, {status: 503});
  const token = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return new Response(null, {status: 401});
  const input = await request.json().catch(() => null);
  if (typeof input?.courseId !== 'string' || typeof input.workId !== 'string') return new Response(null, {status: 400});
  try {
    const {auth, db} = productionStaff ? staffGradeAdminServices() : studentAdminServices();
    const identity = await auth.verifyIdToken(token, true).catch(() => null);
    if (!identity) return new Response(null, {status: 401});
    await archiveGroupedWork(db, identity.uid, input.courseId, input.workId);
    return new Response(null, {status: 204});
  } catch (error) {
    return new Response(null, {status: error instanceof StudentSyncForbidden ? 403 : 503});
  }
}
