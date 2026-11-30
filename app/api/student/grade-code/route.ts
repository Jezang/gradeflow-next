import {authorizeStudentAdmin} from '../../../../lib/student-admin-authorization';
import {studentAdminServices, studentServerEnabled} from '../../../../lib/student-admin-sdk';
import {manageGradeCode, readGradesWithCode, validGradeCode} from '../../../../lib/student-grade-access';
import {validStudentProjectionId} from '../../../../lib/student-projection-document';
import {parseBangkokDate} from '../../../../lib/work-tracking';

export const runtime = 'nodejs';

function json(body: object, status = 200) {
  return Response.json(body, {status, headers: {'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'}});
}

function accessKey() {
  const raw = process.env.STUDENT_GRADE_CODE_HMAC_KEY;
  if (process.env.NEXT_PUBLIC_STUDENT_GRADE_CODE_ENABLED !== 'true' ||
      !studentServerEnabled() || process.env.STUDENT_GRADE_CODE_ENABLED !== 'true') return null;
  if (!raw || !/^[a-fA-F0-9]{64}$/.test(raw)) {
    console.warn('Student grade code service: key missing or invalid');
    return null;
  }
  return Buffer.from(raw, 'hex');
}

export async function POST(request: Request) {
  const key = accessKey();
  if (!key) return json({error: 'Unavailable'}, 503);
  const body = await request.json().catch(() => null);
  if (!validGradeCode(body?.code) ||
    (body.termId !== undefined && !validStudentProjectionId(body.termId))) return json({error: 'Invalid request'}, 400);
  try {
    const {db} = studentAdminServices();
    const result = await readGradesWithCode(db, body.code, key, body.termId, false, true);
    if (result === 'limited') return json({error: 'Try again later'}, 429);
    return result ? json(result) : json({error: 'Unavailable'}, 403);
  } catch {
    console.warn('Student grade code service: backend operation failed');
    return json({error: 'Unavailable'}, 503);
  }
}

export async function PUT(request: Request) {
  const key = accessKey();
  if (!key) return json({error: 'Unavailable'}, 503);
  const token = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return json({error: 'Authentication required'}, 401);
  try {
    const {auth, db} = studentAdminServices();
    if (!await authorizeStudentAdmin(auth, token)) return json({error: 'Forbidden'}, 403);
    const body = await request.json().catch(() => null);
    if (!validStudentProjectionId(body?.studentId) || (body.action !== 'issue' && body.action !== 'revoke')) {
      return json({error: 'Invalid request'}, 400);
    }
    let window: {opensAt: number; closesAt: number} | undefined;
    if (body.action === 'issue') {
      if (typeof body.opensAt !== 'string' || typeof body.closesAt !== 'string') return json({error: 'Invalid time window'}, 400);
      try {
        const opensAt = parseBangkokDate(body.opensAt);
        const closesAt = parseBangkokDate(body.closesAt);
        if (opensAt === null || closesAt === null || closesAt <= opensAt || closesAt <= Date.now() ||
          closesAt - Date.now() > 30 * 86_400_000) return json({error: 'Invalid time window'}, 400);
        window = {opensAt, closesAt};
      } catch {
        return json({error: 'Invalid time window'}, 400);
      }
    }
    const result = await manageGradeCode(db, body.studentId, body.action === 'issue', key, window);
    return json(result ?? {revoked: true});
  } catch {
    console.warn('Student grade code service: backend operation failed');
    return json({error: 'Unavailable'}, 503);
  }
}
