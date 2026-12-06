import {collection,doc,runTransaction,serverTimestamp,type Firestore} from 'firebase/firestore';
import {matchesExamPeriod,sameExamPrevious,type ExamPrevious} from './exam-entry.ts';
import {validateZipExamTarget,type ZipExamTarget} from './zipgrade-import.ts';

export type ZipWriteEntry={id:string;score:number;previous:ExamPrevious};
export type ZipWriteTarget=ZipExamTarget;
export type ZipWriteReceipt=
 | {id:string;state:'saved';projection:'synced'|'pending'}
 | {id:string;state:'blocked-or-unknown'|'not-attempted'};

// Keep the transaction within the existing Firestore Rules document-access budget.
export const ZIP_WRITE_LIMIT=3;
export const ZIP_IMPORT_LIMIT=499;

export function zipWriteEnvironment(mode:unknown,project:unknown,enabled:unknown){
 const cloudRunProject=process.env.NEXT_PUBLIC_GRADEFLOW_CLOUD_RUN_QA_PROJECT_ID;
 return enabled==='true'&&((mode==='preview'&&(project==='radeflow-next-staging'||(Boolean(cloudRunProject)&&project===cloudRunProject)))||(mode==='emulator'&&project==='demo-gradeflow'));
}
export function validateZipWriteEntries(target:ZipWriteTarget,entries:readonly ZipWriteEntry[]){
 validateZipExamTarget(target,target.room,target.max,target.title);
 if((target.period===null&&(matchesExamPeriod(target.title,'midterm')||matchesExamPeriod(target.title,'final')))||!entries.length||entries.length>ZIP_IMPORT_LIMIT||new Set(entries.map(e=>e.id)).size!==entries.length)throw Error('Invalid exam selection');
 if(![target.courseId,target.workId].every(id=>/^[A-Za-z0-9_-]{1,128}$/.test(id)))throw Error('Invalid document path');
 for(const e of entries){
  const p=e.previous;
  if(!/^\d{5}$/.test(e.id)||!Number.isFinite(e.score)||e.score<0||e.score>target.max||p?.score===e.score||
    (p!==null&&(typeof p.submitted!=='boolean'||(p.score!==null&&(!p.submitted||!Number.isFinite(p.score)||p.score<0||p.score>target.max))||
      (p.auditId!==null&&typeof p.auditId!=='string')||(p.updatedAt===null||!Number.isSafeInteger(p.updatedAt)||p.updatedAt<0))))throw Error('Invalid reviewed score');
 }
}
export async function importZipGrade(
 target:ZipWriteTarget,entries:readonly ZipWriteEntry[],
 commit:(batch:readonly ZipWriteEntry[])=>Promise<void>,
 sync:(id:string)=>Promise<boolean>,
 onProgress:(receipts:ZipWriteReceipt[])=>void=()=>{},
):Promise<ZipWriteReceipt[]>{
 validateZipWriteEntries(target,entries);
 const receipts:ZipWriteReceipt[]=[];
 for(let start=0;start<entries.length;start+=ZIP_WRITE_LIMIT){
  const batch=entries.slice(start,start+ZIP_WRITE_LIMIT);
  try{
   await commit(batch);
  }catch{
   receipts.push(...batch.map(({id}):ZipWriteReceipt=>({id,state:'blocked-or-unknown'})));
   receipts.push(...entries.slice(start+batch.length).map(({id}):ZipWriteReceipt=>({id,state:'not-attempted'})));
   onProgress([...receipts]);
   return receipts;
  }
  const batchReceipts=batch.map(({id}):ZipWriteReceipt=>({id,state:'saved',projection:'pending'}));
  onProgress([...receipts,...batchReceipts]);
  const synced=await Promise.all(batch.map(({id})=>Promise.resolve().then(()=>sync(id)).catch(()=>false)));
  receipts.push(...batch.map(({id},index):ZipWriteReceipt=>({id,state:'saved',projection:synced[index]?'synced':'pending'})));
  onProgress([...receipts]);
 }
 return receipts;
}

export async function writeStagingZipScores(
 db:Firestore,actor:string,target:ZipWriteTarget,entries:readonly ZipWriteEntry[],mode:unknown,enabled:unknown,
){
 if(!zipWriteEnvironment(mode,db.app.options.projectId,enabled))throw Error('ZipGrade writes disabled');
 if(entries.length>ZIP_WRITE_LIMIT)throw Error('Too many scores in one transaction');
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
