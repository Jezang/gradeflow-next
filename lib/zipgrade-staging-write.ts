import {collection,doc,runTransaction,serverTimestamp,type Firestore} from 'firebase/firestore';
import {sameExamPrevious,type ExamPrevious} from './exam-entry.ts';
import {validateZipExamTarget,type ZipExamTarget} from './zipgrade-import.ts';

export type ZipWriteEntry={id:string;score:number;previous:ExamPrevious};
export type ZipWriteTarget=ZipExamTarget;
export type ZipWriteReceipt={id:string;state:'saved'|'blocked-or-unknown';projection?:'synced'|'pending'};

// Keep the transaction within the existing Firestore Rules document-access budget.
export const ZIP_WRITE_LIMIT=3;

export function zipWriteEnvironment(mode:unknown,project:unknown,enabled:unknown){
 return enabled==='true'&&((mode==='preview'&&project==='radeflow-next-staging')||(mode==='emulator'&&project==='demo-gradeflow'));
}
export function validateZipWriteEntries(target:ZipWriteTarget,entries:readonly ZipWriteEntry[]){
 validateZipExamTarget(target,target.room,target.max,target.title);
 if(!target.period||!entries.length||entries.length>ZIP_WRITE_LIMIT||new Set(entries.map(e=>e.id)).size!==entries.length)throw Error('Invalid exam selection');
 if(![target.courseId,target.workId].every(id=>/^[A-Za-z0-9_-]{1,128}$/.test(id)))throw Error('Invalid document path');
 for(const e of entries){
  const p=e.previous;
  if(!/^\d{5}$/.test(e.id)||!Number.isFinite(e.score)||e.score<0||e.score>target.max||p?.score===e.score||
    (p!==null&&(typeof p.submitted!=='boolean'||(p.score!==null&&(!p.submitted||!Number.isFinite(p.score)||p.score<0||p.score>target.max))||
      (p.auditId!==null&&typeof p.auditId!=='string')||(p.updatedAt===null||!Number.isSafeInteger(p.updatedAt)||p.updatedAt<0))))throw Error('Invalid reviewed score');
 }
}
export async function writeStagingZipScores(
 db:Firestore,actor:string,target:ZipWriteTarget,entries:readonly ZipWriteEntry[],mode:unknown,enabled:unknown,
){
 if(!zipWriteEnvironment(mode,db.app.options.projectId,enabled))throw Error('ZipGrade writes disabled');
 validateZipWriteEntries(target,entries);
 const course=doc(db,'teachingAssignments',target.courseId);
 const work=doc(collection(course,'work'),target.workId);
 const rows=entries.map(entry=>{
  const member=doc(collection(course,'roster'),entry.id);
  const result=doc(collection(work,'submissions'),entry.id);
  return {entry,member,result,audit:doc(collection(result,'history'))};
 });
 await runTransaction(db,async tx=>{
  const cd=(await tx.get(course)).data(),wd=(await tx.get(work)).data();
  if(!cd||cd.active!==true||cd.roomId!==target.room||cd.subjectId!==target.subject||cd.termId!==target.term||
     !wd||wd.active!==true||wd.importPending===true||wd.title!==target.title||wd.maxScore!==target.max)throw Error('Exam or roster changed');
  const updates=[];
  for(const row of rows){
   const {entry,member,result}=row;
   const roster=(await tx.get(member)).data(),saved=(await tx.get(result)).data();
   if(roster?.active!==true||roster.studentId!==entry.id)throw Error('Exam or roster changed');
   const previous:ExamPrevious=saved?{score:saved.score,submitted:saved.submitted,auditId:saved.auditId??null,updatedAt:saved.updatedAt?.toMillis?.()??null}:null;
   if(!sameExamPrevious(previous,entry.previous))throw Error('Reviewed score changed');
   updates.push({...row,saved});
  }
  for(const {entry,result,audit,saved} of updates){
   const next={studentId:entry.id,submitted:true,score:entry.score,updatedBy:actor,updatedAt:serverTimestamp()};
   if(saved){
    tx.set(audit,{beforeScore:saved.score,beforeSubmitted:saved.submitted,afterScore:entry.score,afterSubmitted:true,actor,at:serverTimestamp()});
    tx.set(result,{...next,auditId:audit.id,...(saved.legacy?{legacy:saved.legacy}:{})});
   }else tx.set(result,next);
  }
 });
}
