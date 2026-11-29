import {studentAdminServices, studentServerEnabled} from '../../../../lib/student-admin-sdk';
import {validStudentProjectionId} from '../../../../lib/student-projection-document';
import {readStaffStudentResults, staffTrialEnabled} from '../../../../lib/student-staff-results';

export const runtime = 'nodejs';
function json(body:object,status=200) {
  return Response.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
}
export async function POST(request:Request) {
  if (!staffTrialEnabled(process.env) || !studentServerEnabled()) return json({error:'Unavailable'},503);
  const token = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return json({error:'Forbidden'},403);
  const body = await request.json().catch(()=>null);
  if (typeof body?.studentNumber !== 'string' || !/^[0-9]{1,32}$/.test(body.studentNumber) ||
      (body.termId !== undefined && !validStudentProjectionId(body.termId)) ||
      (body.ranks !== undefined && typeof body.ranks !== 'boolean')) return json({error:'Invalid request'},400);
  try {
    const {auth,db} = studentAdminServices();
    const identity = await auth.verifyIdToken(token,true).catch(()=>null);
    if (!identity) return json({error:'Forbidden'},403);
    const result = await readStaffStudentResults(db,identity.uid,body.studentNumber,body.termId,body.ranks===true);
    return result ? json(result) : json({error:'Forbidden or not found'},403);
  } catch {return json({error:'Unavailable'},503);}
}
