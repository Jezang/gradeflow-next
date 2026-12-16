// Emulator-only candidate: deliberately not imported by UI or API.
// Existing V1 Rules enforce authorization and matching history for edits.
// The limit below is a probe ceiling, NOT an approved production batch size.
import {doc,runTransaction,serverTimestamp,Timestamp,type Firestore} from 'firebase/firestore';
type Prior={submitted:boolean;score:number|null;auditId:string|null;updatedAt:{seconds:number;nanoseconds:number}};
type Change={id:string;score:number;expected:Prior|null};
export type SyntheticImport={actor:string;courseId:string;workId:string;roomId:string;subjectId:string;termId:string;maxScore:number;operationId:string;rows:Change[]};
const safe=(s:string)=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(s)&&!/^__.*__$/.test(s);
export function importPrior(data:Record<string,unknown>):Prior{
 const at=data.updatedAt;
 if(!(at instanceof Timestamp)||typeof data.submitted!=='boolean'||!(data.score===null||(typeof data.score==='number'&&Number.isFinite(data.score)))||!(data.auditId===undefined||typeof data.auditId==='string'))throw Error('invalid existing record');
 return {submitted:data.submitted,score:data.score as number|null,auditId:(data.auditId as string|undefined)??null,updatedAt:{seconds:at.seconds,nanoseconds:at.nanoseconds}};
}
function samePrior(a:Prior,b:Prior){return a.submitted===b.submitted&&a.score===b.score&&a.auditId===b.auditId&&a.updatedAt.seconds===b.updatedAt.seconds&&a.updatedAt.nanoseconds===b.updatedAt.nanoseconds;}
export async function commitSyntheticImport(db:Firestore,input:SyntheticImport){
 if(db.app.options.projectId!=='demo-gradeflow')throw Error('synthetic project only');
 const {actor,courseId,workId,roomId,subjectId,termId,maxScore,operationId,rows}=input;
 if(![actor,courseId,workId,roomId,subjectId,termId,operationId].every(safe)||!Number.isFinite(maxScore)||maxScore<=0||maxScore>1000||!Array.isArray(rows)||rows.length<1||rows.length>50||new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>!safe(r.id)||!Number.isFinite(r.score)||r.score<0||r.score>maxScore))throw Error('invalid import');
 const course=doc(db,'teachingAssignments',courseId),work=doc(course,'work',workId),profile=doc(db,'profiles',actor);
 // Deterministic audit IDs permit a stale retry to fail without writing duplicates.
 // A durable import receipt / unknown-outcome recovery remains a release blocker.
 const plan=rows.map(row=>({row,roster:doc(course,'roster',row.id),sub:doc(work,'submissions',row.id)}));
 return runTransaction(db,async tx=>{
  const [c,w,p]=await Promise.all([tx.get(course),tx.get(work),tx.get(profile)]);
  const C=c.data(),W=w.data(),P=p.data();
  if(P?.active!==true||!(P.role==='admin'||P.role==='super_admin'||(P.role==='teacher'&&C?.teacherUid===actor)))throw Error('forbidden actor');
  if(C?.active!==true||C.roomId!==roomId||C.subjectId!==subjectId||C.termId!==termId||W?.active!==true||W.importPending===true||W.maxScore!==maxScore)throw Error('stale scope');
  const live=await Promise.all(plan.map(async x=>({...x,rosterDoc:await tx.get(x.roster),subDoc:await tx.get(x.sub)})));
  // Complete all reads and validation before any write.
  for(const x of live){
   const roster=x.rosterDoc.data(),prior=x.subDoc.data();
   if(roster?.active!==true||roster.studentId!==x.row.id)throw Error('inactive roster');
   if(x.row.expected===null){if(x.subDoc.exists())throw Error('stale record');}
   else if(!prior||prior.studentId!==x.row.id||!samePrior(importPrior(prior),x.row.expected))throw Error('stale record');
  }
  for(const x of live){
   const prior=x.subDoc.data(),next={studentId:x.row.id,submitted:true,score:x.row.score,updatedBy:actor,updatedAt:serverTimestamp()};
   if(prior){
    const audit=doc(x.sub,'history','import_'+operationId);
    tx.set(audit,{beforeScore:prior.score,beforeSubmitted:prior.submitted,afterScore:x.row.score,afterSubmitted:true,actor,at:serverTimestamp()});
    tx.set(x.sub,{...next,auditId:audit.id,...(prior.legacy!==undefined?{legacy:prior.legacy}:{})});
   }else tx.set(x.sub,next);
  }
  return {committed:live.length};
 });
}
