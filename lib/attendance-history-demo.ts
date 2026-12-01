// Synthetic attendance history and merit preview only. No Firebase, real roster or awards.
import {classSessionKey,validAttendance,attendanceMeritPreview,type ClassAttendance} from './class-attendance.ts';
export type AttendanceHistoryMark={id:string;status:ClassAttendance};
export type AttendanceHistorySession={course:string;date:string;period:string;marks:AttendanceHistoryMark[]};
export type HistoryStudent={id:string;no:number;name:string};
export const DEMO_COURSE='synthetic-english';
export function demoAttendanceHistory(){return {
 roster:[{id:'demo-1',no:1,name:'นักเรียนจำลอง 1'},{id:'demo-2',no:2,name:'นักเรียนจำลอง 2'},{id:'demo-3',no:3,name:'นักเรียนจำลอง 3'}],
 sessions:[
 {course:DEMO_COURSE,date:'2026-12-01',period:'2',marks:[{id:'demo-1',status:'present'},{id:'demo-2',status:'late'},{id:'demo-3',status:'leave'}]},
 {course:DEMO_COURSE,date:'2026-12-02',period:'2',marks:[{id:'demo-1',status:'present'},{id:'demo-2',status:'absent'}]},
 {course:DEMO_COURSE,date:'2026-12-03',period:'3',marks:[{id:'demo-1',status:'late'},{id:'demo-2',status:'present'},{id:'demo-3',status:'present'}]},
 ] as AttendanceHistorySession[]};}
export function summarizeAttendanceHistory(course:string,roster:readonly HistoryStudent[],sessions:readonly AttendanceHistorySession[],present:number,late:number){
 if(course!==DEMO_COURSE||roster.length>100||sessions.length>60||attendanceMeritPreview('present',present,late)===null||new Set(roster.map(r=>r.id)).size!==roster.length)throw Error('Invalid synthetic history');
 const ids=new Set(roster.map(r=>r.id)),keys=new Set<string>();
 const ordered=sessions.map(s=>{
  const key=classSessionKey(s.date,s.period);
  if(s.course!==course||!key||keys.has(key)||s.marks.length>roster.length||new Set(s.marks.map(m=>m.id)).size!==s.marks.length||s.marks.some(m=>!ids.has(m.id)||!validAttendance(m.status)))throw Error('Invalid or duplicate session');
  keys.add(key);return {key,marks:new Map(s.marks.map(m=>[m.id,m.status]))};
 }).sort((a,b)=>a.key.localeCompare(b.key));
 const rows=roster.map(r=>{
  const counts={present:0,late:0,leave:0,absent:0,unmarked:0};let merit=0;
  for(const session of ordered){const status=session.marks.get(r.id);if(status){counts[status]++;merit+=attendanceMeritPreview(status,present,late)!}else counts.unmarked++}
  return {...r,...counts,merit,history:ordered.map(s=>({session:s.key,status:s.marks.get(r.id)??'unmarked' as const}))};
 }).sort((a,b)=>a.no-b.no);
 return {kind:'synthetic-attendance-history' as const,writeStatus:'not-written' as const,course,sessionCount:ordered.length,rows,meritTotal:rows.reduce((n,r)=>n+r.merit,0)};
}
