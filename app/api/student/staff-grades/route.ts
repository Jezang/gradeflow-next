import {staffGradeAdminServices} from '../../../../lib/student-admin-sdk';
import {validStudentProjectionId} from '../../../../lib/student-projection-document';
import {readStaffStudentResults, staffGradeLookupEnabled} from '../../../../lib/student-staff-results';

export const runtime = 'nodejs';
function json(body:object,status=200,timing?:string) {
  return Response.json(body,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer',...(timing?{'Server-Timing':timing}:{})}});
}
export async function POST(request:Request) {
  if (!staffGradeLookupEnabled(process.env)) return json({error:'Unavailable'},503);
  const token = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return json({error:'Forbidden'},403);
  const body = await request.json().catch(()=>null);
  if (typeof body?.studentNumber !== 'string' || !/^[0-9]{1,32}$/.test(body.studentNumber) ||
      (body.termId !== undefined && !validStudentProjectionId(body.termId)) ||
      (body.ranks !== undefined && typeof body.ranks !== 'boolean') ||
      (body.initial !== undefined && typeof body.initial !== 'boolean') || (body.initial === true && body.termId !== undefined) ||
      (body.ranksOnly !== undefined && typeof body.ranksOnly !== 'boolean') ||
      (body.ranksOnly === true && (body.ranks !== true || body.initial === true || body.termId === undefined))) return json({error:'Invalid request'},400);
  try {
    const start=performance.now();
    const {auth,db} = staffGradeAdminServices();
    const identity = await auth.verifyIdToken(token,true).catch(()=>null);
    if (!identity) return json({error:'Forbidden'},403);
    const authorizedAt=performance.now();
    const result = await readStaffStudentResults(db,identity.uid,body.studentNumber,body.termId,body.ranks===true,body.initial===true,body.ranksOnly===true);
    const finishedAt=performance.now();
    const timing='auth;dur='+Math.round(authorizedAt-start)+', source;dur='+Math.round(finishedAt-authorizedAt);
    return result ? json(result,200,timing) : json({error:'Forbidden or not found'},403);
  } catch {return json({error:'Unavailable'},503);}
}
