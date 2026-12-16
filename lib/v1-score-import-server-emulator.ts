// Shared import transaction; production requires the dedicated guarded app.
// Never accept an actor from a request body: the route verifies a revoked-aware ID token.
import {createHash} from 'node:crypto';
import type {App} from 'firebase-admin/app';
import {requireProductionImportApp,productionImportFirestore} from './v1-score-import-production.ts';
import {getFirestore,FieldValue,Timestamp} from 'firebase-admin/firestore';
import {planPublishedStudentWork,applyPublishedStudentWorkPlan} from './student-auto-sync.ts';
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
export type ImportProject=ImportEmulatorProject|'gradeflow-next';
import {requireImportControl} from './v1-score-import-control.ts';
function requireImportRuntime(app:App,project:ImportProject){
 if(project==='gradeflow-next'){requireProductionImportApp(app);return;}
 if(!['demo-gradeflow-import','demo-gradeflow'].includes(project)||app.options.projectId!==project||!/^(127\.0\.0\.1|localhost):[1-9]\d{0,4}$/.test(process.env.FIRESTORE_EMULATOR_HOST??'')||process.env.VERCEL==='1'||process.env.NODE_ENV==='production')throw Error('isolated loopback emulator only');
}
export type ImportScope=Pick<ServerImport,'courseId'|'workId'|'roomId'|'subjectId'|'termId'|'maxScore'>;
const sameWorkScope=(a:ImportScope,b:ImportScope)=>a.courseId===b.courseId&&a.workId===b.workId&&a.roomId===b.roomId&&a.subjectId===b.subjectId&&a.termId===b.termId;
const sameScope=(a:ImportScope,b:ImportScope)=>sameWorkScope(a,b)&&a.maxScore===b.maxScore;
export function importJournalCollections(project:ImportProject){
 const prefix=project==='gradeflow-next'?'v1Import':'v1SyntheticImport';
 return {pending:prefix+'Pending',cancelled:prefix+'Cancelled',reconciled:prefix+'Reconciled'};
}
const journalRef=(db:FirebaseFirestore.Firestore,project:ImportProject,actor:string)=>db.doc(importJournalCollections(project).pending+'/'+actor);
const cancellationRef=(db:FirebaseFirestore.Firestore,project:ImportProject,actor:string,operationId:string)=>db.doc(importJournalCollections(project).cancelled+'/'+actor+'/operations/'+operationId);
const reconciliationRef=(db:FirebaseFirestore.Firestore,project:ImportProject,actor:string,operationId:string)=>db.doc(importJournalCollections(project).reconciled+'/'+actor+'/operations/'+operationId);
const scopeOnly=(s:ImportScope):ImportScope=>({courseId:s.courseId,workId:s.workId,roomId:s.roomId,subjectId:s.subjectId,termId:s.termId,maxScore:s.maxScore});
export function fingerprint(verifiedActor:string,input:ServerImport){
 const {courseId,workId,roomId,subjectId,termId,maxScore,operationId,allowUpdates,rows}=input;
 if(![verifiedActor,courseId,workId,roomId,subjectId,termId,operationId].every(safe)||!Number.isFinite(maxScore)||maxScore<=0||maxScore>1000||typeof allowUpdates!=='boolean'||!Array.isArray(rows)||rows.length<1||rows.length>50||new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>!safe(r.id)||!validScore(r.score,maxScore)||(r.expected!==null&&(!allowUpdates||!validPrior(r.expected,maxScore)))))throw Error('invalid import');
 const canonicalRows=[...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(r=>({id:r.id,score:r.score,expected:r.expected===null?null:{submitted:r.expected.submitted,score:r.expected.score,auditId:r.expected.auditId,updatedAt:{seconds:r.expected.updatedAt.seconds,nanoseconds:r.expected.updatedAt.nanoseconds}}}));
 const digest=createHash('sha256').update(JSON.stringify({verifiedActor,courseId,workId,roomId,subjectId,termId,maxScore,operationId,allowUpdates,rows:canonicalRows})).digest('hex');
 return {canonicalRows,digest};
}
async function authorizeScope(db:FirebaseFirestore.Firestore,tx:FirebaseFirestore.Transaction,verifiedActor:string,scope:ImportScope,project:ImportProject){
 await requireImportControl(db,tx,project);
 const {courseId,workId,roomId,subjectId,termId,maxScore}=scope;
 if(![verifiedActor,courseId,workId,roomId,subjectId,termId].every(safe)||!Number.isFinite(maxScore)||maxScore<=0||maxScore>1000)throw Error('invalid import');
 const course=db.doc('teachingAssignments/'+courseId),work=course.collection('work').doc(workId);
 const [actorDoc,c,w]=await tx.getAll(db.doc('profiles/'+verifiedActor),course,work);
 const actor=actorDoc.data(),C=c.data(),W=w.data();
 if(actor?.active!==true||!C||!(actor.role==='super_admin'||actor.role==='admin'||(actor.role==='teacher'&&C.teacherUid===verifiedActor)))throw Error('forbidden actor');
 if(C.active!==true||C.roomId!==roomId||C.subjectId!==subjectId||C.termId!==termId||!safe(C.teacherUid)||W?.active!==true||W.importPending===true||W.maxScore!==maxScore)throw Error('stale scope');
 const teacher=C.teacherUid===verifiedActor?actor:(await tx.get(db.doc('profiles/'+C.teacherUid))).data();
 if(teacher?.active!==true||!['teacher','admin','super_admin'].includes(teacher.role))throw Error('inactive course teacher');
 return {course,work};
}
function checkedJournal(actor:string,data:FirebaseFirestore.DocumentData|undefined){
 if(!data||data.version!==1||data.actor!==actor||typeof data.syncAcknowledged!=='boolean'||!(data.createdAt instanceof Timestamp)||!data.payload||fingerprint(actor,data.payload).digest!==data.digest)throw Error('operation conflict');
 return data as {version:1;actor:string;payload:ServerImport;digest:string;syncAcknowledged:boolean;createdAt:Timestamp};
}
const matchesReceipt=(receipt:FirebaseFirestore.DocumentData|undefined,actor:string,digest:string)=>receipt?.actor===actor&&receipt.digest===digest&&receipt.state==='committed'&&receipt.version===1;
// Conservative recovery: absence of a receipt alone is not sufficient if
// source data changed or an import history survived an inconsistent restore.
async function unchangedPriorRows(tx:FirebaseFirestore.Transaction,work:FirebaseFirestore.DocumentReference,input:ServerImport){
 const refs=input.rows.map(row=>({row,sub:work.collection('submissions').doc(row.id)}));
 const records=await tx.getAll(...refs.map(x=>x.sub));
 const audits=await tx.getAll(...refs.map(x=>x.sub.collection('history').doc('import_'+input.operationId)));
 return refs.every(({row},i)=>{
  if(audits[i].exists)return false;
  const data=records[i].data();
  if(row.expected===null)return !records[i].exists;
  if(!data||data.studentId!==row.id)return false;
  try{return same(readPrior(data,input.maxScore),row.expected);}catch{return false;}
 });
}
// In stale committed recovery, deliberately require the exact original
// submissions, active roster, valid current max and linked history. A later
// score edit, withdrawal, absent/corrupt evidence or over-max score is review.
async function exactCommittedEvidence(db:FirebaseFirestore.Firestore,tx:FirebaseFirestore.Transaction,course:FirebaseFirestore.DocumentReference,work:FirebaseFirestore.DocumentReference,actor:string,input:ServerImport,receipt:FirebaseFirestore.DocumentData|undefined,currentMax:number){
 const {canonicalRows,digest}=fingerprint(actor,input);
 const rowIds=canonicalRows.map(r=>r.id),updatedIds=canonicalRows.filter(r=>r.expected!==null).map(r=>r.id);
 if(!matchesReceipt(receipt,actor,digest)||receipt!.count!==canonicalRows.length||JSON.stringify(receipt!.rowIds)!==JSON.stringify(rowIds)||JSON.stringify(receipt!.updatedIds)!==JSON.stringify(updatedIds)||!(receipt!.committedAt instanceof Timestamp))return false;
 const at=receipt!.committedAt as Timestamp;
 const refs=canonicalRows.map(row=>({row,sub:work.collection('submissions').doc(row.id),student:db.doc('students/'+row.id),roster:course.collection('roster').doc(row.id)}));
 const records=await tx.getAll(...refs.flatMap(x=>[x.sub,x.student,x.roster,x.sub.collection('history').doc('import_'+input.operationId)]));
 return refs.every(({row},i)=>{
  const [sub,student,roster,audit]=records.slice(i*4,i*4+4),data=sub.data(),h=audit.data();
  if(student.data()?.active!==true||roster.data()?.active!==true||roster.data()?.studentId!==row.id||
    !data||data.studentId!==row.id||data.updatedBy!==actor||data.submitted!==true||data.score!==row.score||!validScore(data.score,currentMax)||
    !(data.updatedAt instanceof Timestamp)||!data.updatedAt.isEqual(at))return false;
  if(row.expected===null)return data.auditId==null&&!audit.exists;
  return data.auditId==='import_'+input.operationId&&!!h&&h.actor===actor&&h.afterScore===row.score&&h.afterSubmitted===true&&h.beforeScore===row.expected.score&&h.beforeSubmitted===row.expected.submitted&&h.at instanceof Timestamp&&h.at.isEqual(at);
 });
}
function sameReconciliation(proof:FirebaseFirestore.DocumentData|undefined,receipt:FirebaseFirestore.DocumentData|undefined,actor:string,scope:ImportScope){
 return !!proof&&proof.actor===actor&&proof.version===1&&proof.reason==='max-score-changed'&&proof.scope&&sameScope(proof.scope,scope)&&proof.previousScope&&sameWorkScope(proof.previousScope,scope)&&!sameScope(proof.previousScope,scope)&&typeof proof.digest==='string'&&matchesReceipt(receipt,actor,proof.digest)&&proof.committedAt instanceof Timestamp&&receipt!.committedAt instanceof Timestamp&&proof.committedAt.isEqual(receipt!.committedAt)&&proof.reconciledAt instanceof Timestamp;
}
export async function prepareImportJournal(app:App,actor:string,input:ServerImport,project:ImportProject){
 requireImportRuntime(app,project);
 const {digest}=fingerprint(actor,input),db=importFirestore(app,project),ref=journalRef(db,project,actor);
 return db.runTransaction(async tx=>{
  const {work}=await authorizeScope(db,tx,actor,input,project);
  const [pending,receipt,cancelled,reconciled]=await tx.getAll(ref,work.collection('importReceipts').doc(input.operationId),cancellationRef(db,project,actor,input.operationId),reconciliationRef(db,project,actor,input.operationId));
  if(cancelled.exists||reconciled.exists)throw Error('operation cancelled');
  if(receipt.exists&&!matchesReceipt(receipt.data(),actor,digest))throw Error('operation conflict');
  if(pending.exists){const prior=checkedJournal(actor,pending.data());if(prior.digest!==digest)throw Error('pending operation');return {state:'prepared'};}
  tx.create(ref,{version:1,actor,digest,payload:input,syncAcknowledged:false,createdAt:FieldValue.serverTimestamp()});
  return {state:'prepared'};
 });
}
export async function recoverImportJournal(app:App,actor:string,scope:ImportScope,project:ImportProject){
 requireImportRuntime(app,project);
 const db=importFirestore(app,project);
 return db.runTransaction(async tx=>{
  const {course,work}=await authorizeScope(db,tx,actor,scope,project);
  const pending=await tx.get(journalRef(db,project,actor));
  if(!pending.exists)return {state:'none'};
  const prior=checkedJournal(actor,pending.data());
  if(!sameWorkScope(prior.payload,scope))return {state:'other-scope'};
  const receipt=await tx.get(work.collection('importReceipts').doc(prior.payload.operationId));
  if(receipt.exists&&!matchesReceipt(receipt.data(),actor,prior.digest))throw Error('operation conflict');
  if(!sameScope(prior.payload,scope)){
   // Current authorization is mandatory. Only maxScore may differ; never
   // return outdated student rows, even to the original actor.
   const [cancelled,reconciled]=await tx.getAll(cancellationRef(db,project,actor,prior.payload.operationId),reconciliationRef(db,project,actor,prior.payload.operationId));
   if(cancelled.exists||reconciled.exists)return {state:'stale-review'};
   if(receipt.exists){
    if(!await exactCommittedEvidence(db,tx,course,work,actor,prior.payload,receipt.data(),scope.maxScore))return {state:'stale-review'};
    return {state:'stale-reconcilable',operationId:prior.payload.operationId};
   }
   if(prior.syncAcknowledged||!await unchangedPriorRows(tx,work,prior.payload))return {state:'stale-review'};
   return {state:'stale-cancellable',operationId:prior.payload.operationId};
  }
  return {state:'pending',payload:prior.payload,receiptExists:receipt.exists};
 },{readOnly:true});
}
// Only an acknowledged sync can mark the confirmed request releasable. This is
// separate from source writes and never asserts Student Portal visibility.
export async function markImportJournalSync(app:App,actor:string,input:ServerImport,project:ImportProject){
 requireImportRuntime(app,project);
 const {digest}=fingerprint(actor,input),db=importFirestore(app,project),ref=journalRef(db,project,actor);
 return db.runTransaction(async tx=>{
  const {work}=await authorizeScope(db,tx,actor,input,project);
  const [pending,receipt]=await tx.getAll(ref,work.collection('importReceipts').doc(input.operationId));
  if(!matchesReceipt(receipt.data(),actor,digest))throw Error('operation conflict');
  if(!pending.exists)return; // another device already acknowledged this receipt
  const prior=checkedJournal(actor,pending.data());
  if(prior.digest!==digest)throw Error('pending operation');
  if(!prior.syncAcknowledged)tx.update(ref,{syncAcknowledged:true});
 });
}
export async function clearImportJournal(app:App,actor:string,scope:ImportScope,operationId:string,action:'cancel'|'finish',project:ImportProject){
 requireImportRuntime(app,project);
 if(!safe(operationId))throw Error('invalid import');
 const db=importFirestore(app,project),ref=journalRef(db,project,actor);
 return db.runTransaction(async tx=>{
  const {work}=await authorizeScope(db,tx,actor,scope,project);
  const tombstone=cancellationRef(db,project,actor,operationId);
  const [pending,receipt,cancelled]=await tx.getAll(ref,work.collection('importReceipts').doc(operationId),tombstone);
  if(cancelled.exists&&(!sameScope(cancelled.data()!.scope,scope)||cancelled.data()!.actor!==actor))throw Error('operation conflict');
  if(!pending.exists){
   if(action==='finish'&&receipt.data()?.actor===actor&&receipt.data()?.state==='committed')return {state:'cleared'};
   if(action==='cancel'&&!receipt.exists){
    if(!cancelled.exists)tx.create(tombstone,{actor,scope:scopeOnly(scope),cancelledAt:FieldValue.serverTimestamp()});
    return {state:'cleared'};
   }
   throw Error('operation conflict');
  }
  const prior=checkedJournal(actor,pending.data());
  if(!sameScope(prior.payload,scope)||prior.payload.operationId!==operationId)throw Error('pending operation');
  if(action==='cancel'&&receipt.exists)throw Error('operation conflict');
  if(action==='finish'&&(!prior.syncAcknowledged||!matchesReceipt(receipt.data(),actor,prior.digest)))throw Error('operation conflict');
  // Prevent delayed prepare/commit from resurrecting an explicitly cancelled operation.
  // Neither a cancellation nor a finish changes grades.
  if(action==='cancel'&&!cancelled.exists)tx.create(tombstone,{actor,scope:scopeOnly(scope),cancelledAt:FieldValue.serverTimestamp()});
  tx.delete(ref);
  return {state:'cleared'};
 });
}
// Explicit, metadata-only cancellation after a score-maximum change.
// The caller supplies their authorized CURRENT scope, not the old payload.
// All checks, tombstone creation and journal removal share one transaction.
export async function cancelStaleImportJournal(app:App,actor:string,scope:ImportScope,operationId:string,project:ImportProject){
 requireImportRuntime(app,project);
 if(!safe(operationId))throw Error('invalid import');
 const db=importFirestore(app,project),ref=journalRef(db,project,actor);
 return db.runTransaction(async tx=>{
  const {work}=await authorizeScope(db,tx,actor,scope,project);
  const tombstone=cancellationRef(db,project,actor,operationId);
  const [pending,receipt,cancelled,reconciled]=await tx.getAll(ref,work.collection('importReceipts').doc(operationId),tombstone,reconciliationRef(db,project,actor,operationId));
  if(receipt.exists||reconciled.exists)throw Error('operation conflict');
  if(!pending.exists){
   // Retry after a lost response: accept only our matching cancellation proof.
   const proof=cancelled.data();
   if(proof?.actor===actor&&proof.reason==='max-score-changed'&&proof.scope&&sameWorkScope(proof.scope,scope))return {state:'cleared'};
   throw Error('operation conflict');
  }
  const prior=checkedJournal(actor,pending.data());
  if(cancelled.exists||prior.payload.operationId!==operationId||!sameWorkScope(prior.payload,scope)||sameScope(prior.payload,scope)||prior.syncAcknowledged)throw Error('operation conflict');
  if(!await unchangedPriorRows(tx,work,prior.payload))throw Error('operation conflict');
  tx.create(tombstone,{actor,scope:scopeOnly(prior.payload),reason:'max-score-changed',cancelledAt:FieldValue.serverTimestamp()});
  tx.delete(ref);
  return {state:'cleared'};
 });
}
// Read-only lookup for an old client entry after a lost cancel/reconcile
// response. No local payload should be discarded based on absence alone.
export async function checkStaleImportOutcome(app:App,actor:string,scope:ImportScope,operationId:string,project:ImportProject){
 requireImportRuntime(app,project);
 if(!safe(operationId))throw Error('invalid import');
 const db=importFirestore(app,project);
 return db.runTransaction(async tx=>{
  const {work}=await authorizeScope(db,tx,actor,scope,project);
  const [pending,receipt,cancelled,reconciled]=await tx.getAll(journalRef(db,project,actor),work.collection('importReceipts').doc(operationId),cancellationRef(db,project,actor,operationId),reconciliationRef(db,project,actor,operationId));
  if(pending.exists)return {state:'stale-review'};
  const proof=cancelled.data();
  if(!receipt.exists&&!reconciled.exists&&proof?.actor===actor&&proof.reason==='max-score-changed'&&proof.scope&&sameWorkScope(proof.scope,scope))return {state:'stale-cancellable',operationId};
  if(!cancelled.exists&&sameReconciliation(reconciled.data(),receipt.data(),actor,scope))return {state:'stale-reconcilable',operationId};
  return {state:'stale-review'};
 },{readOnly:true});
}
// For the same work and changed maximum only. Preserve the receipt and all
// source scores/history. Read all evidence and existing publication plans
// first, then atomically apply only projection changes and completion proof.
export async function reconcileStaleImportJournal(app:App,actor:string,scope:ImportScope,operationId:string,project:ImportProject){
 requireImportRuntime(app,project);
 if(!safe(operationId))throw Error('invalid import');
 const db=importFirestore(app,project),ref=journalRef(db,project,actor);
 return db.runTransaction(async tx=>{
  const {course,work}=await authorizeScope(db,tx,actor,scope,project);
  const completion=reconciliationRef(db,project,actor,operationId);
  const [pending,receipt,cancelled,reconciled]=await tx.getAll(ref,work.collection('importReceipts').doc(operationId),cancellationRef(db,project,actor,operationId),completion);
  if(cancelled.exists)throw Error('operation conflict');
  if(!pending.exists){
   if(sameReconciliation(reconciled.data(),receipt.data(),actor,scope))return {state:'reconciled'};
   throw Error('operation conflict');
  }
  const prior=checkedJournal(actor,pending.data());
  if(reconciled.exists||prior.payload.operationId!==operationId||!sameWorkScope(prior.payload,scope)||sameScope(prior.payload,scope)||!receipt.exists||
    !await exactCommittedEvidence(db,tx,course,work,actor,prior.payload,receipt.data(),scope.maxScore))throw Error('operation conflict');
  const plans=[];
  // Serial reads avoid overlapping transaction reads when a later plan
  // rejects (for example, an invalid publication). No write starts until
  // every plan is complete; a failure leaves no dangling read promises.
  for(const row of prior.payload.rows){
   plans.push(await planPublishedStudentWork(db,tx,actor,scope.courseId,scope.workId,row.id));
  }
  for(const plan of plans)applyPublishedStudentWorkPlan(tx,plan);
  tx.create(completion,{version:1,actor,scope:scopeOnly(scope),previousScope:scopeOnly(prior.payload),digest:prior.digest,reason:'max-score-changed',committedAt:receipt.data()!.committedAt,reconciledAt:FieldValue.serverTimestamp()});
  tx.delete(ref);
  return {state:'reconciled'};
 });
}
export async function commitServerImportEmulator(app:App,verifiedActor:string,input:ServerImport,project:ImportProject='demo-gradeflow-import',requireJournal=false){
 requireImportRuntime(app,project);
 if(project==='gradeflow-next'&&!requireJournal)throw Error('production import requires journal');
 const {maxScore,operationId,rows}=input,{canonicalRows,digest}=fingerprint(verifiedActor,input);
 const rowIds=canonicalRows.map(r=>r.id),updatedIds=canonicalRows.filter(r=>r.expected!==null).map(r=>r.id);
 const db=importFirestore(app,project);
 return db.runTransaction(async tx=>{
  const {course,work}=await authorizeScope(db,tx,verifiedActor,input,project);
  const receipt=work.collection('importReceipts').doc(operationId),rec=await tx.get(receipt);
  if(requireJournal){
   const [pending,cancelled,reconciled]=await tx.getAll(journalRef(db,project,verifiedActor),cancellationRef(db,project,verifiedActor,operationId),reconciliationRef(db,project,verifiedActor,operationId));
   if(cancelled.exists||reconciled.exists)throw Error('operation cancelled');
   if(pending.exists){if(checkedJournal(verifiedActor,pending.data()).digest!==digest)throw Error('pending operation');}
   else if(!rec.exists)throw Error('pending operation');
  }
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

// Import-only projection path: recheck the operational stop switch in the same
// transaction as each projection write. Existing V1 single-score sync is unchanged.
export async function syncImportProjection(app:App,actor:string,courseId:string,workId:string,studentId:string,project:ImportProject){
 requireImportRuntime(app,project);
 const db=importFirestore(app,project);
 return db.runTransaction(async tx=>{
  await requireImportControl(db,tx,project);
  applyPublishedStudentWorkPlan(tx,await planPublishedStudentWork(db,tx,actor,courseId,workId,studentId));
 });
}

function importFirestore(app:App,project:ImportProject):FirebaseFirestore.Firestore{
 return project==='gradeflow-next'?productionImportFirestore(app):getFirestore(app);
}
