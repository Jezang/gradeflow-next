import {publishedStudentSummary} from '../../../../lib/student-published-results';
import type {StudentWork} from '../../../../lib/student-foundation';

export const runtime = 'nodejs';

function json(body: object, status = 200) {
  return Response.json(body, {status, headers: {'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'}});
}

// UX-only prototype: no Firebase access, no real student identifiers or scores.
// Production must stay closed until a student-level authorization design is approved.
const term = {id: 'demo-term', label: 'ภาคเรียนตัวอย่าง'};
const ids = new Set(['00001', '00002']);
function demoWorks(number: string): StudentWork[] {
  return [
    {id:'demo-1', title:'แบบฝึกหัด 1', course:'วิชาตัวอย่าง', maxScore:20, score:number === '00001' ? 18 : 15, submitted:true, deadline:null, revisionDeadline:null},
    {id:'demo-2', title:'แบบฝึกหัด 2', course:'วิชาตัวอย่าง', maxScore:10, score:0, submitted:true, deadline:null, revisionDeadline:null},
    {id:'demo-3', title:'ใบงาน 3', course:'วิชาตัวอย่าง', maxScore:10, score:null, submitted:true, deadline:null, revisionDeadline:null},
    {id:'demo-4', title:'ใบงาน 4', course:'วิชาตัวอย่าง', maxScore:10, score:null, submitted:false, deadline:null, revisionDeadline:null},
  ];
}
export async function POST(request: Request) {
  if (process.env.VERCEL !== '1' || process.env.VERCEL_ENV !== 'preview' ||
      process.env.STUDENT_PORTAL_SERVER_ENABLED !== 'true' ||
      process.env.STUDENT_PORTAL_PROJECT_ID !== 'radeflow-next-staging') {
    return json({error:'Unavailable'}, 503);
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.studentNumber !== 'string' || !/^[0-9]{1,32}$/.test(body.studentNumber) ||
      (body.termId !== undefined && body.termId !== term.id) ||
      (body.ranks !== undefined && typeof body.ranks !== 'boolean')) {
    return json({error:'Invalid request'}, 400);
  }
  if (!ids.has(body.studentNumber)) return json({error:'Not found'}, 403);
  if (body.termId === undefined) return json({terms:[term]});
  const works = demoWorks(body.studentNumber);
  return json({
    summary:publishedStudentSummary(works),
    standings:body.ranks === true ? {room:null, overall:null} : null,
    works:works.map(({id,title,course,score,maxScore,submitted}) => ({id,title,subject:course,score,maxScore,submitted})),
  });
}
