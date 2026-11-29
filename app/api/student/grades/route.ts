import {studentAdminServices, studentServerEnabled} from '../../../../lib/student-admin-sdk';
import {authorizeStudentAdmin} from '../../../../lib/student-admin-authorization';
import {manageGradeCode, readGradesWithCode, validGradeCode} from '../../../../lib/student-grade-access';
import {validStudentProjectionId} from '../../../../lib/student-projection-document';

export const runtime = 'nodejs';

function json(body: object, status = 200) {
  return Response.json(body, {status, headers: {'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'}});
}

function digestKey() {
  const key = process.env.STUDENT_GRADE_CODE_HMAC_KEY;
  if (!key || !/^[a-fA-F0-9]{64}$/.test(key)) throw Error('Grade access unavailable');
  return Buffer.from(key, 'hex');
}

export async function POST(request: Request) {
  if (!studentServerEnabled()) return json({error: 'Unavailable'}, 503);
  const body = await request.json().catch(() => null);
  if (!validGradeCode(body?.code) ||
      (body.termId !== undefined && !validStudentProjectionId(body.termId)) || (body.ranks !== undefined && typeof body.ranks !== 'boolean')) return json({error: 'Invalid code'}, 400);
  try {
    const result = await readGradesWithCode(studentAdminServices().db, body.code, digestKey(), body.termId, body.ranks === true);
    if (result === 'limited') return json({error: 'Too many attempts'}, 429);
    return result ? json(result) : json({error: 'Invalid code'}, 403);
  } catch {
    return json({error: 'Unavailable'}, 503);
  }
}

export async function PUT(request: Request) {
  if (!studentServerEnabled()) return json({error: 'Unavailable'}, 503);
  const token = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return json({error: 'Forbidden'}, 403);
  const body = await request.json().catch(() => null);
  if (!validStudentProjectionId(body?.studentId) || (body.action !== 'issue' && body.action !== 'revoke')) {
    return json({error: 'Invalid request'}, 400);
  }
  try {
    const {auth, db} = studentAdminServices();
    if (!await authorizeStudentAdmin(auth, token)) return json({error: 'Forbidden'}, 403);
    const result = await manageGradeCode(db, body.studentId, body.action === 'issue', digestKey());
    return json(result ?? {revoked: true});
  } catch {
    return json({error: 'Unavailable'}, 503);
  }
}
