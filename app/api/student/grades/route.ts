import {publishedStudentSummary, publishedPlace} from '../../../../lib/student-published-results.ts';
import {studentProgress} from '../../../../lib/student-foundation.ts';
import {rank, place, rate, type Summary} from '../../../../lib/ranking.ts';
import type {StudentWork} from '../../../../lib/student-foundation';

export const runtime = 'nodejs';

function json(body: object, status = 200) {
  return Response.json(body, {status, headers: {'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer'}});
}

// UX-only prototype: no Firebase access, no real student identifiers or scores.
// Production must stay closed until a student-level authorization design is approved.
const term = {id: 'demo-term', label: 'ภาคเรียนตัวอย่าง'};
const ids = new Set(['00001', '00002', '00003', '00004']);
function demoWorks(number: string, now = Date.now()): (StudentWork & {recordedAt?:number})[] {
  if(number==='00004')return [];
  const day = 86_400_000;
  const works: (StudentWork & {recordedAt?:number})[] = [
    {id:'demo-1', title:'แบบฝึกหัด 1', course:'วิชาตัวอย่าง', maxScore:20, score:number === '00001' ? 18 : 15, submitted:true, deadline:null, revisionDeadline:null, recordedAt:now},
    {id:'demo-2', title:'แบบฝึกหัด 2', course:'วิชาตัวอย่าง', maxScore:10, score:0, submitted:true, deadline:null, revisionDeadline:null, recordedAt:now-day},
    {id:'demo-3', title:'ใบงาน 3', course:'วิชาตัวอย่าง', maxScore:10, score:null, submitted:true, deadline:null, revisionDeadline:null, recordedAt:now-day*2},
    {id:'demo-4', title:'ใบงาน 4', course:'วิชาตัวอย่าง', maxScore:10, score:null, submitted:false, deadline:now+day, revisionDeadline:null},
  ];
  return number==='00003'?works.map(work=>({...work,submitted:true,score:work.score??work.maxScore,recordedAt:work.recordedAt??now})):works;
}
function demoStandings(number: string) {
  const row = (id: string, expected: number, submitted: number): Summary =>
    ({id, name:'', expected, submitted, points:0, maximum:0, graded:0});
  const ownRow = (id: string, items: StudentWork[]) => {
    const progress = studentProgress(items);
    return row(id, progress.total, progress.submitted);
  };
  // All cohorts are invented for this preview, not loaded from any database.

  // The full-bloom fixture replaces one existing fictional 4/4 cohort member.
  // Keep the original cohort size and rank distribution unchanged.
  const room = [ownRow('00001', demoWorks('00001')), ownRow('00002', demoWorks('00002')),ownRow('00003', demoWorks('00003')),
    ...[4,3,2,2,1,0,0].map((count,i) => row('demo-room-' + i,4,count))];
  const overall = [...room, ...[4,4,4,3,2,1,0,0,0,0].map((count,i) => row('demo-other-' + i,4,count))];
  function board(cohort:Summary[]){
    const ownRank = publishedPlace(cohort,number);
    return {rank:ownRank,podium:ownRank===null?[]:rank(cohort).slice(0,3).map((entry,index,top)=>({
      rank:place(top,index),percent:Math.round(rate(entry)*1000)/10,own:entry.id===number,
    }))};
  }
  return {room:board(room),overall:board(overall)};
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
  const hall=body.ranks===true?demoStandings(body.studentNumber):null;
  return json({
    summary:publishedStudentSummary(works),
    standings:hall?{room:hall.room.rank,overall:hall.overall.rank}:null,
    ...(hall?{hall}:{}),
    works:works.map(({id,title,course,score,maxScore,submitted,deadline,revisionDeadline,recordedAt}) => ({id,title,subject:course,score,maxScore,submitted,deadline,revisionDeadline,recordedAt})),
  });
}
