// Emulator-only server transaction. Production is intentionally not implemented.
// Never accept an actor from a request body: a future route must verify a revoked-aware ID token.
import {createHash} from 'node:crypto';
import type {App} from 'firebase-admin/app';
import {getFirestore,FieldValue,Timestamp} from 'firebase-admin/firestore';
type Prior={submitted:boolean;score:number|null;auditId:string|null;updatedAt:{seconds:number;nanoseconds:number}};
type Change={id:string;score:number;expected:Prior|null};
export type ServerImport={courseId:string;workId:string;roomId:string;subjectId:string;termId:string;maxScore:number;operationId:string;allowUpdates:boolean;rows:Change[]};
const safe=(s:unknown):s is string=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(s)&&!/^__.*__$/.test(s);
const validScore=(s:unknown,max:number):s is number=>typeof s==='number'&&Number.isFinite(s)&&s>=0&&s<=max;
function validPrior(p:Prior,max:number){
 return !!p&&typeof p.submitted==='boolean'&&(p.score===null||validScore(p.score,max))&&(p.submitted||p.score===null)&&(p.auditId===null||safe(p.auditId))&&!!p.updatedAt&&Number.isSafeInteger(p.updatedAt.seconds)&&Number.isInteger(p.updatedAt.nanoseconds)&&p.updatedAt.nanoseconds>=0&&p.updatedAt.nanoseconds<1e9;
}
function readPrior(data:FirebaseFirestore.DocumentData,max:number):Prior{
 const at=data.updatedAt;
 if(!(at instanceof Timestamp))throw Error('invalid existing timestamp');
 const p={submitted:data.submitted,score:data.score,auditId:data.auditId??null,updatedAt:{seconds:at.seconds,nanoseconds:at.nanoseconds}};
 if(!validPrior(p,max))throw Error('invalid existing record');
 return p;
}
function same(a:Prior,b:Prior){return a.submitted===b.submitted&&a.score===b.score&&a.auditId===b.auditId&&a.updatedAt.seconds===b.updatedAt.seconds&&a.updatedAt.nanoseconds===b.updatedAt.nanoseconds;}
export type ImportEmulatorProject='demo-gradeflow-import'|'demo-gradeflow';
function requireEmulator(app:App,project:ImportEmulatorProject){
 if(!['demo-gradeflow-import','demo-gradeflow'].includes(project)||app.options.projectId!==project||!/^(127\.0\.0\.1|localhost):[1-9]\d{0,4}$/.test(process.env.FIRESTORE_EMULATOR_HOST??'')||process.env.VERCEL==='1'||process.env.NODE_ENV==='production')throw Error('isolated loopback emulator only');
}
export async function commitServerImportEmulator(app:App,verifiedActor:string,input:ServerImport,project:ImportEmulatorProject='demo-gradeflow-import'){
 requireEmulator(app,project);
 const {courseId,workId,roomId,subjectId,termId,maxScore,operationId,allowUpdates,rows}=input;
 if(![verifiedActor,courseId,workId,roomId,subjectId,termId,operationId].every(safe)||!Number.isFinite(maxScore)||maxScore<=0||maxScore>1000||typeof allowUpdates!=='boolean'||!Array.isArray(rows)||rows.length<1||rows.length>50||new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>!safe(r.id)||!validScore(r.score,maxScore)||(r.expected!==null&&(!allowUpdates||!validPrior(r.expected,maxScore)))))throw Error('invalid import');
 // Canonical fingerprint binds the receipt to actor, complete scope, consent and scores.
 const canonicalRows=[...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(r=>({id:r.id,score:r.score,expected:r.expected===null?null:{submitted:r.expected.submitted,score:r.expected.score,auditId:r.expected.auditId,updatedAt:{seconds:r.expected.updatedAt.seconds,nanoseconds:r.expected.updatedAt.nanoseconds}}}));
 const rowIds=canonicalRows.map(r=>r.id),updatedIds=canonicalRows.filter(r=>r.expected!==null).map(r=>r.id);
 const digest=createHash('sha256').update(JSON.stringify({verifiedActor,courseId,workId,roomId,subjectId,termId,maxScore,operationId,allowUpdates,rows:canonicalRows})).digest('hex');
 const db=getFirestore(app),course=db.doc('teachingAssignments/'+courseId),work=course.collection('work').doc(workId),receipt=work.collection('importReceipts').doc(operationId);
 return db.runTransaction(async tx=>{
  const [actorDoc,c,w,rec]=await tx.getAll(db.doc('profiles/'+verifiedActor),course,work,receipt);
  const actor=actorDoc.data(),C=c.data(),W=w.data();
  if(actor?.active!==true||!C||!(actor.role==='super_admin'||actor.role==='admin'||(actor.role==='teacher'&&C.teacherUid===verifiedActor)))throw Error('forbidden actor');
  if(C.active!==true||C.roomId!==roomId||C.subjectId!==subjectId||C.termId!==termId||!safe(C.teacherUid)||W?.active!==true||W.importPending===true||W.maxScore!==maxScore)throw Error('stale scope');
  const teacher=C.teacherUid===verifiedActor?actor:(await tx.get(db.doc('profiles/'+C.teacherUid))).data();
  if(teacher?.active!==true||!['teacher','admin','super_admin'].includes(teacher.role))throw Error('inactive course teacher');
  if(rec.exists){
   const r=rec.data();
   if(r?.digest!==digest||r.actor!==verifiedActor||r.count!==rows.length||r.state!=='committed'||r.version!==1||JSON.stringify(r.rowIds)!==JSON.stringify(rowIds)||JSON.stringify(r.updatedIds)!==JSON.stringify(updatedIds)||!(r.committedAt instanceof Timestamp))throw Error('operation conflict');
   // A restored or retained receipt alone is not evidence that its scores survived recovery.
   // Later legitimate score changes are allowed; do not overwrite them during replay.
   const refs=canonicalRows.map(row=>({
    row,sub:work.collection('submissions').doc(row.id),
   }));
   const current=await tx.getAll(...refs.map(ref=>ref.sub));
   const updated=refs.filter(ref=>ref.row.expected!==null);
   const audits=updated.length?await tx.getAll(...updated.map(ref=>ref.sub.collection('history').doc('import_'+operationId))):[];
   const at=r.committedAt;
   for(let i=0;i<refs.length;i++){
    const row=refs[i].row,data=current[i].data(),t=data?.updatedAt;
    if(!data||data.studentId!==row.id||!(t instanceof Timestamp)||t.seconds<at.seconds||(t.seconds===at.seconds&&t.nanoseconds<at.nanoseconds))throw Error('operation conflict');
    if(t.isEqual(at)&&(data.updatedBy!==verifiedActor||data.score!==row.score||data.submitted!==true||
       (row.expected===null?data.auditId!=null:data.auditId!=='import_'+operationId)))throw Error('operation conflict');
   }
   for(let i=0;i<updated.length;i++){
    const row=updated[i].row,h=audits[i].data();
    if(!h||h.actor!==verifiedActor||h.afterScore!==row.score||h.afterSubmitted!==true||
       h.beforeScore!==row.expected!.score||h.beforeSubmitted!==row.expected!.submitted||
       !(h.at instanceof Timestamp)||!h.at.isEqual(at))throw Error('operation conflict');
   }
   return {committed:rows.length,replayed:true};
  }
  const refs=canonicalRows.map(row=>({row,student:db.doc('students/'+row.id),roster:course.collection('roster').doc(row.id),sub:work.collection('submissions').doc(row.id)}));
  const snaps=await tx.getAll(...refs.flatMap(r=>[r.student,r.roster,r.sub]));
  const plan=refs.map((r,i)=>({...r,studentDoc:snaps[i*3],rosterDoc:snaps[i*3+1],subDoc:snaps[i*3+2]}));
  for(const x of plan){
   if(x.studentDoc.data()?.active!==true||x.rosterDoc.data()?.active!==true||x.rosterDoc.data()?.studentId!==x.row.id)throw Error('inactive or unknown student');
   const old=x.subDoc.data();
   if(x.row.expected===null){if(x.subDoc.exists)throw Error('stale record');}
   else if(!old||old.studentId!==x.row.id||!same(readPrior(old,maxScore),x.row.expected))throw Error('stale record');
  }
  for(const x of plan){
   const old=x.subDoc.data(),next={studentId:x.row.id,score:x.row.score,submitted:true,updatedBy:verifiedActor,updatedAt:FieldValue.serverTimestamp()};
   if(old){
    const audit=x.sub.collection('history').doc('import_'+operationId);
    tx.create(audit,{beforeScore:old.score,beforeSubmitted:old.submitted,afterScore:x.row.score,afterSubmitted:true,actor:verifiedActor,at:FieldValue.serverTimestamp()});
    tx.set(x.sub,{...next,auditId:audit.id,...(old.legacy!==undefined?{legacy:old.legacy}:{})});
   }else tx.create(x.sub,next);
  }
  tx.create(receipt,{version:1,digest,actor:verifiedActor,count:rows.length,rowIds,updatedIds,state:'committed',committedAt:FieldValue.serverTimestamp()});
  return {committed:rows.length,replayed:false};
 });
}
