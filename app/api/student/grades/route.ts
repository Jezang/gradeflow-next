import {publishedStudentSummary, publishedPlace} from '../../../../lib/student-published-results.ts';
import {studentProgress} from '../../../../lib/student-foundation.ts';
import type {Summary} from '../../../../lib/ranking.ts';
import type {StudentWork} from '../../../../lib/student-foundation';

export const runtime = 'nodejs';

function json(body: object, status = 200) {
  return Response.json(body, {status, headers: {'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'}});
}

// UX-only prototype: no Firebase access, no real student identifiers or scores.
// Production must stay closed until a student-level authorization design is approved.
const term = {id: 'demo-term', label: 'ภาคเรียนตัวอย่าง'};
const ids = new Set(['00001', '00002', '00003', '00004']);
function demoWorks(number: string): StudentWork[] {
  if(number==='00004')return [];
  const works: StudentWork[] = [
    {id:'demo-1', title:'แบบฝึกหัด 1', course:'วิชาตัวอย่าง', maxScore:20, score:number === '00001' ? 18 : 15, submitted:true, deadline:null, revisionDeadline:null},
    {id:'demo-2', title:'แบบฝึกหัด 2', course:'วิชาตัวอย่าง', maxScore:10, score:0, submitted:true, deadline:null, revisionDeadline:null},
    {id:'demo-3', title:'ใบงาน 3', course:'วิชาตัวอย่าง', maxScore:10, score:null, submitted:true, deadline:null, revisionDeadline:null},
    {id:'demo-4', title:'ใบงาน 4', course:'วิชาตัวอย่าง', maxScore:10, score:null, submitted:false, deadline:null, revisionDeadline:null},
  ];
  return number==='00003'?works.map(work=>({...work,submitted:true,score:work.score??work.maxScore})):works;
}
function demoStandings(number: string) {
  const row = (id: string, expected: number, submitted: number): Summary =>
    ({id, name:'', expected, submitted, points:0, maximum:0, graded:0});
  const ownRow = (id: string, items: StudentWork[]) => {
    const progress = studentProgress(items);
    return row(id, progress.total, progress.submitted);
  };
  // All cohorts are invented for this preview, not loaded from any database.
  if(number==='00004')return {room:null,overall:null};
  // The full-bloom fixture replaces one existing fictional 4/4 cohort member.
  // Keep the original cohort size and rank distribution unchanged.
  const room = [ownRow('00001', demoWorks('00001')), ownRow('00002', demoWorks('00002')),ownRow('00003', demoWorks('00003')),
    ...[4,3,2,2,1,0,0].map((count,i) => row('demo-room-' + i,4,count))];
  const overall = [...room, ...[4,4,4,3,2,1,0,0,0,0].map((count,i) => row('demo-other-' + i,4,count))];
  return {room:publishedPlace(room,number), overall:publishedPlace(overall,number)};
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
    standings:body.ranks === true ? demoStandings(body.studentNumber) : null,
    works:works.map(({id,title,course,score,maxScore,submitted}) => ({id,title,subject:course,score,maxScore,submitted})),
  });
}
