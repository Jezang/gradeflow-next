import {collection,doc,runTransaction,serverTimestamp,type Firestore} from 'firebase/firestore';
import {sameExamPrevious,type ExamPrevious} from './exam-entry.ts';
import {validateZipExamTarget,type ZipExamTarget} from './zipgrade-import.ts';

export type ZipWriteEntry={id:string;score:number;previous:ExamPrevious};
export type ZipWriteTarget=ZipExamTarget;
export type ZipWriteReceipt={id:string;state:'saved'|'blocked-or-unknown'|'not-attempted';projection?:'synced'|'pending'};

export function zipWriteEnvironment(mode:unknown,project:unknown,enabled:unknown){
 return enabled==='true'&&((mode==='preview'&&project==='radeflow-next-staging')||(mode==='emulator'&&project==='demo-gradeflow'));
}
export function validateZipWriteEntries(target:ZipWriteTarget,entries:readonly ZipWriteEntry[]){
 validateZipExamTarget(target,target.room,target.max,target.title);
 if(!target.period||!entries.length||entries.length>50||new Set(entries.map(e=>e.id)).size!==entries.length)throw Error('Invalid exam selection');
 if(![target.courseId,target.workId].every(id=>/^[A-Za-z0-9_-]{1,128}$/.test(id)))throw Error('Invalid document path');
 for(const e of entries){
  const p=e.previous;
  if(!/^\d{5}$/.test(e.id)||!Number.isFinite(e.score)||e.score<0||e.score>target.max||p?.score===e.score||
    (p!==null&&(typeof p.submitted!=='boolean'||(p.score!==null&&(!p.submitted||!Number.isFinite(p.score)||p.score<0||p.score>target.max))||
      (p.auditId!==null&&typeof p.auditId!=='string')||(p.updatedAt===null||!Number.isSafeInteger(p.updatedAt)||p.updatedAt<0))))throw Error('Invalid reviewed score');
 }
}
export async function writeStagingZipScore(db:Firestore,actor:string,target:ZipWriteTarget,entry:ZipWriteEntry,mode:unknown,enabled:unknown){
 if(!zipWriteEnvironment(mode,db.app.options.projectId,enabled))throw Error('ZipGrade writes disabled');
 validateZipWriteEntries(target,[entry]);
 const course=doc(db,'teachingAssignments',target.courseId);
 const work=doc(collection(course,'work'),target.workId);
 const member=doc(collection(course,'roster'),entry.id);
 const result=doc(collection(work,'submissions'),entry.id);
 const audit=doc(collection(result,'history'));
 await runTransaction(db,async tx=>{
  const [c,w,r,s]=await Promise.all([tx.get(course),tx.get(work),tx.get(member),tx.get(result)]);
  const cd=c.data(),wd=w.data(),rd=r.data(),sd=s.data();
  if(!cd||cd.active!==true||cd.roomId!==target.room||cd.subjectId!==target.subject||cd.termId!==target.term||
     !wd||wd.active!==true||wd.importPending===true||wd.title!==target.title||wd.maxScore!==target.max||
     !rd||rd.active!==true||rd.studentId!==entry.id)throw Error('Exam or roster changed');
  const previous:ExamPrevious=sd?{score:sd.score,submitted:sd.submitted,auditId:sd.auditId??null,updatedAt:sd.updatedAt?.toMillis?.()??null}:null;
  if(!sameExamPrevious(previous,entry.previous))throw Error('Reviewed score changed');
  const next={studentId:entry.id,submitted:true,score:entry.score,updatedBy:actor,updatedAt:serverTimestamp()};
  if(sd){
   tx.set(audit,{beforeScore:sd.score,beforeSubmitted:sd.submitted,afterScore:entry.score,afterSubmitted:true,actor,at:serverTimestamp()});
   tx.set(result,{...next,auditId:audit.id,...(sd.legacy?{legacy:sd.legacy}:{})});
  }else tx.set(result,next);
 });
}
