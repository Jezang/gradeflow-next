import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {handleSyntheticImport} from '../lib/v1-score-import-auth-emulator.ts';
assert.match(process.env.FIRESTORE_EMULATOR_HOST??'',/^127\.0\.0\.1:\d+$/);
assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST??'',/^127\.0\.0\.1:\d+$/);
// Redacted error name/code only, for this loopback-only synthetic suite.
process.env.V1_SCORE_IMPORT_EMULATOR_ENABLED='true';
const projectId='demo-gradeflow-import',app=initializeApp({projectId},'v1-import-auth-test');
const db=getFirestore(app),auth=getAuth(app);
after(async()=>{await db.terminate();await deleteApp(app)});
async function signup(tag){
 const r=await fetch('http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST+'/identitytoolkit.googleapis.com/v1/accounts:signUp?key='+projectId,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'synthetic-'+tag+'@example.test',password:'SyntheticOnly123!',returnSecureToken:true})});
 assert.equal(r.status,200);const u=await r.json();assert.ok(u.idToken&&u.localId);return {uid:u.localId,token:u.idToken};
}
const teacher=await signup('teacher'),other=await signup('other'),student=await signup('student'),disabled=await signup('disabled');
for(const [user,role] of [[teacher,'teacher'],[other,'teacher'],[student,'student'],[disabled,'teacher']])await db.doc('profiles/'+user.uid).set({role,active:true});
await auth.updateUser(disabled.uid,{disabled:true});
async function seed(tag,n=1){
 const courseId='SYN-auth-'+tag,workId='SYN-work',roomId='SYN-room',subjectId='SYN-eng',termId='SYN-term',operationId='SYN-receipt';
 const course=db.doc('teachingAssignments/'+courseId),work=course.collection('work').doc(workId),receipt=work.collection('importReceipts').doc(operationId),batch=db.batch();
 batch.set(course,{active:true,teacherUid:teacher.uid,roomId,subjectId,termId});
 batch.set(work,{active:true,maxScore:20,title:'Synthetic midterm'});
 const rows=Array.from({length:n},(_,i)=>({id:'SYN-'+tag+'-'+i,score:i%21,expected:null}));
 for(const row of rows){batch.set(db.doc('students/'+row.id),{active:true});batch.set(course.collection('roster').doc(row.id),{studentId:row.id,active:true});}
 await batch.commit();
 return {work,receipt,input:{courseId,workId,roomId,subjectId,termId,operationId,maxScore:20,allowUpdates:false,rows}};
}
function call(f,token=teacher.token,body=f.input,options={}){
 return handleSyntheticImport(options.app??app,new Request(options.url??'http://127.0.0.1/synthetic-import',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:typeof body==='string'?body:JSON.stringify(body)}),options.project??projectId,options.sync??false);
}
async function empty(f){assert.equal((await f.receipt.get()).exists,false);assert.equal((await f.work.collection('submissions').get()).size,0);}
test('auth emulator: missing invalid and disabled tokens cannot write',async()=>{
 const f=await seed('unauth');
 for(const token of ['', 'not-a-token',disabled.token])assert.equal((await call(f,token)).status,401);
 await empty(f);
});
test('auth emulator: valid student and other teacher denied; forged actor field rejected',async()=>{
 const f=await seed('forbidden');
 for(const user of [student,other])assert.equal((await call(f,user.token)).status,403);
 assert.equal((await call(f,other.token,{...f.input,actor:teacher.uid})).status,400);
 await empty(f);
});
test('auth emulator: authenticated 50-row import records token UID and durable receipt',async()=>{
 const f=await seed('valid',50);
 const result=await call(f);assert.equal(result.status,200);assert.deepEqual(await result.json(),{committed:50,replayed:false,portalSync:'not-attempted'});
 assert.equal((await f.receipt.get()).get('actor'),teacher.uid);
 for(const row of f.input.rows){const s=await f.work.collection('submissions').doc(row.id).get();assert.equal(s.get('score'),row.score);assert.equal(s.get('updatedBy'),teacher.uid);}
 const retry=await call(f);assert.equal(retry.status,200);assert.equal((await retry.json()).replayed,true);
 assert.equal((await call(f,teacher.token,{...f.input,rows:f.input.rows.map((r,i)=>i?r:{...r,score:1})})).status,409);
 assert.equal((await call(f,other.token)).status,403);
});
test('auth emulator: malformed, duplicate, oversized and cross-scope payloads fail closed',async()=>{
 const f=await seed('invalid');
 for(const body of ['{','x'.repeat(65537),{...f.input,rows:[null]},{...f.input,rows:[...f.input.rows,...f.input.rows]},{...f.input,rows:[{...f.input.rows[0],score:21}]}])assert.equal((await call(f,teacher.token,body)).status,400);
 assert.equal((await call(f,teacher.token,{...f.input,roomId:'SYN-wrong'})).status,409);
 await empty(f);
});
test('auth emulator: wrong project and non-loopback URL disabled before write',async()=>{
 const f=await seed('isolation'),wrong=initializeApp({projectId:'demo-gradeflow'},'wrong-auth-import');
 try{assert.equal((await call(f,teacher.token,f.input,{app:wrong})).status,503);assert.equal((await call(f,teacher.token,f.input,{url:'https://example.invalid/import'})).status,503);}finally{await deleteApp(wrong)}
 await empty(f);
});


// Cross-layer acceptance: real V1 CSV engine, authenticated journal-mode handler,
// Firestore Emulator, existing V1 source reader, projection sync and score export.
// This is not a browser-to-API test; no app route is exposed.
import {parseScoreCsv,mapScoreRows,previewScoreImport} from '../lib/v1-score-import-preview.ts';
import {syncPublishedStudentWork,StudentSyncForbidden} from '../lib/student-auto-sync.ts';
import {projectionWorkId} from '../lib/student-source-mapper.ts';
import {verifiedSchoolNumber,readSchoolGoogleResults} from '../lib/student-school-google.ts';
import {readVerifiedStudentScores} from '../lib/student-verified-scores.ts';
import {scoreColumn} from '../lib/score-summary.ts';
import {Timestamp} from 'firebase-admin/firestore';

test('import integration: CSV to authenticated save, own source scores, gated projection and SGS payload',async()=>{
 const f=await seed('integration',3);
 const [a,b,c]=f.input.rows.map(r=>r.id);
 const {courseId,workId,subjectId,termId}=f.input;
 const sub=id=>f.work.collection('submissions').doc(id);
 const version='0123456789abcdef0123456789abcdef';
 const uidA='SYN-portal-a',uidB='SYN-portal-b';
 const term=uid=>db.doc('studentPortalViews/'+uid+'/terms/'+termId);
 const projected=uid=>term(uid).collection('works').doc(projectionWorkId(courseId,workId));
 const now=1700000000000,clock=()=>now;
 const batch=db.batch();
 batch.set(db.doc('terms/'+termId),{name:'Synthetic midterm term'});
 batch.set(db.doc('subjects/'+subjectId),{name:'Synthetic English'});
 batch.set(db.doc('portalConfig/student'),{enabled:true});
 batch.set(db.doc('portalConfig/studentScoreWindow'),{opensAt:now-1000,closesAt:now+60000});
 for(const [sid,code,uid] of [[a,'00001',uidA],[b,'00002',uidB],[c,'00003','SYN-portal-c']]){
  batch.set(db.doc('students/'+sid),{code,active:true});
  batch.set(db.doc('studentPortalOwners/'+sid),{studentId:sid,uid});
  batch.set(db.doc('studentPortalBindings/'+uid),{studentId:sid,uid,active:true,credentialVersion:version});
 }
 batch.set(term(uidA),{label:'Synthetic published term'});
 // B has no publication. Its source read must remain separate from projection.
 batch.set(sub(b),{studentId:b,submitted:true,score:7,updatedBy:teacher.uid,updatedAt:Timestamp.fromMillis(1000)});
 await batch.commit();
 const parsed=parseScoreCsv('Student ID,Score\n'+a+',0\n'+b+',20\n'+c+',');
 const rows=mapScoreRows(parsed,0,1);
 const prior=(await sub(b).get()).data();
 const roster=[a,b,c].map(id=>({id,active:true}));
 const submissions=[{id:b,submitted:prior.submitted,score:prior.score,auditId:prior.auditId??null}];
 const preview=previewScoreImport({rows,roster,submissions,targetMax:20,allowUpdates:true});
 assert.equal(preview.errors,0);assert.equal(preview.proposedChanges,2);
 assert.equal(preview.rows.find(r=>r.id===c).reason,'blank-score');
 // Attach the exact observed revision, as the Scanner does in emulator mode.
 const changes=preview.rows.filter(r=>r.status==='create'||r.status==='update').map(r=>({
  id:r.id,score:r.score,expected:r.expected===null?null:{...r.expected,updatedAt:{seconds:prior.updatedAt.seconds,nanoseconds:prior.updatedAt.nanoseconds}}
 }));
 const input={...f.input,operationId:'SYN-integration-commit',allowUpdates:true,rows:changes};
 const receiptRef=f.work.collection('importReceipts').doc(input.operationId);
 const journal=db.doc('v1SyntheticImportPending/'+teacher.uid);
 const {courseId:ci,workId:wi,roomId,subjectId:si,termId:ti,maxScore,operationId}=input;
 const scope={courseId:ci,workId:wi,roomId,subjectId:si,termId:ti,maxScore};
 const send=(body,token=teacher.token)=>call(f,token,body,{sync:true});
 assert.equal((await send(input)).status,409,'Journal-mode commit requires explicit preparation');
 assert.equal((await send({action:'prepare',payload:input})).status,200);
 assert.equal((await receiptRef.get()).exists,false);
 assert.equal((await sub(a).get()).exists,false);
 assert.equal((await sub(b).get()).get('score'),7);
 await db.doc('portalConfig/student').set({enabled:false});
 const result=await send(input);
 assert.equal(result.status,200);assert.deepEqual(await result.json(),{committed:2,replayed:false,portalSync:'retry-needed'});
 assert.equal((await journal.get()).get('syncAcknowledged'),false);
 assert.equal((await send({action:'finish',scope,operationId})).status,409);
 assert.equal((await projected(uidA).get()).exists,false);
 await db.doc('portalConfig/student').set({enabled:true});
 assert.equal((await sub(a).get()).get('score'),0);
 assert.equal((await sub(b).get()).get('score'),20);
 assert.equal((await sub(c).get()).exists,false);
 const saved=(await sub(b).get()).data(),receipt=(await receiptRef.get()).data();
 assert.ok(receipt);
 const googleNumber=code=>{
  const email=code+'@spw.ac.th',uid='SYN-google-'+code,provider='SYN-provider-'+code;
  return verifiedSchoolNumber({uid,email,email_verified:true,firebase:{sign_in_provider:'google.com',identities:{'google.com':[provider]}}},{uid,email,emailVerified:true,disabled:false,providerData:[{providerId:'google.com',uid:provider,email}]});
 };
 // Google claims are synthetic fixtures, not live Google sign-in.
 const A=await readSchoolGoogleResults(db,googleNumber('00001'),termId,false,clock);
 const B=await readSchoolGoogleResults(db,googleNumber('00002'),termId,false,clock);
 const C=await readSchoolGoogleResults(db,googleNumber('00003'),termId,false,clock);
 assert.equal(A.works.length,1);assert.equal(A.works[0].score,0);
 assert.equal(B.works.length,1);assert.equal(B.works[0].score,20);
 assert.equal(C.works.length,1);assert.equal(C.works[0].score,null);
 assert.ok(!JSON.stringify(A).includes(b));assert.ok(!JSON.stringify(B).includes(a));
 assert.equal(await readSchoolGoogleResults(db,'00001',termId,false,()=>now+60000),null);
 // Retry through the same authenticated handler used by the Scanner, not
 // a direct sync helper. A different teacher must not recover or replay it.
 assert.equal((await send({action:'pending',scope},other.token)).status,403);
 assert.equal((await send(input,other.token)).status,403);
 await assert.rejects(syncPublishedStudentWork(db,other.uid,courseId,workId,a),StudentSyncForbidden);
 const retry=await send(input);
 assert.equal(retry.status,200);
 assert.deepEqual(await retry.json(),{committed:2,replayed:true,portalSync:'acknowledged'});
 assert.equal((await journal.get()).get('syncAcknowledged'),true);
 const again=await send(input);
 assert.equal(again.status,200);
 assert.deepEqual(await again.json(),{committed:2,replayed:true,portalSync:'acknowledged'});
 assert.equal((await send({action:'finish',scope,operationId})).status,200);
 assert.equal((await journal.get()).exists,false);
 assert.equal((await projected(uidA).get()).get('score'),0);
 assert.equal((await term(uidB).get()).exists,false);
 assert.equal((await projected(uidB).get()).exists,false);
 const published=await readVerifiedStudentScores(db,{uid:uidA,version},clock);
 assert.equal(published.terms[0].works[0].score,0);
 assert.equal(await readVerifiedStudentScores(db,{uid:uidA,version:'f'.repeat(32)},clock),null);
 assert.equal((await readVerifiedStudentScores(db,{uid:uidB,version},clock)).terms.length,0);
 assert.deepEqual((await receiptRef.get()).data(),receipt);
 assert.deepEqual((await sub(b).get()).data(),saved);
 assert.equal((await sub(b).collection('history').get()).size,1);
 const output=scoreColumn(await Promise.all([c,b,a].map(async id=>{
  const d=(await sub(id).get()).data();
  return {id,name:'Synthetic only',no:[a,b,c].indexOf(id)+1,submitted:d?.submitted===true,score:d?.score??null};
 })));
 assert.deepEqual(output,{count:3,plain:'0\n20\n',html:'<table><tbody><tr><td>0</td></tr><tr><td>20</td></tr><tr><td></td></tr></tbody></table>'});
 assert.throws(()=>scoreColumn([{id:a,name:'Synthetic only',no:2,submitted:true,score:0}]));
 // A retracted publication must never be recreated by a later sync.
 await projected(uidA).delete();await term(uidA).delete();
 const afterRetraction=await send(input);
 assert.equal(afterRetraction.status,200);
 assert.deepEqual(await afterRetraction.json(),{committed:2,replayed:true,portalSync:'acknowledged'});
 assert.equal((await projected(uidA).get()).exists,false);
 assert.equal((await journal.get()).exists,false);
 assert.deepEqual((await receiptRef.get()).data(),receipt);
 assert.deepEqual((await sub(b).get()).data(),saved);
 assert.equal((await sub(b).collection('history').get()).size,1);
 assert.equal((await sub(a).get()).get('score'),0);
});

// The authenticated HTTP journal mode is the same mode used by the local
// Scanner route. A second sign-in has no browser storage or original token.
test('durable import journal: stage, cross-device lookup, cancellation and committed recovery',async()=>{
 const f=await seed('journal',2),g=await seed('journal-other',1);
 const scope=({courseId,workId,roomId,subjectId,termId,maxScore})=>({courseId,workId,roomId,subjectId,termId,maxScore});
 const journal=db.doc('v1SyntheticImportPending/'+teacher.uid);
 const send=(body,token=teacher.token)=>call(f,token,body,{sync:true});
 const getState=async (body,token)=>{const r=await send(body,token);assert.equal(r.status,200);return r.json()};
 const fresh=await fetch('http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST+'/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+projectId,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'synthetic-teacher@example.test',password:'SyntheticOnly123!',returnSecureToken:true})});
 assert.equal(fresh.status,200);const {idToken:secondToken,localId}=await fresh.json();assert.equal(localId,teacher.uid);
 const status={action:'pending',scope:scope(f.input)};
 const pendingAction=(action,input)=>({action,scope:scope(input),operationId:input.operationId});
 const tombstone=db.doc('v1SyntheticImportCancelled/'+teacher.uid+'/operations/'+f.input.operationId);
 assert.equal((await send(f.input)).status,409,'Commit without staged journal must fail');
 await empty(f);
 assert.deepEqual(await getState({action:'prepare',payload:f.input}),{state:'prepared'});
 await empty(f);
 assert.deepEqual(await getState(status,secondToken),{state:'pending',payload:f.input,receiptExists:false});
 assert.deepEqual(await getState({action:'pending',scope:scope(g.input)},secondToken),{state:'other-scope'});
 assert.equal((await send(status,other.token)).status,403);
 await db.doc('profiles/'+other.uid).update({role:'admin'});
 try{assert.deepEqual(await getState(status,other.token),{state:'none'},'Different authorized actor cannot read this pending payload');}
 finally{await db.doc('profiles/'+other.uid).update({role:'teacher'});}
 assert.equal((await send({action:'prepare',payload:g.input},secondToken)).status,409);
 assert.equal((await send({...f.input,rows:[{...f.input.rows[0],score:1},f.input.rows[1]]},secondToken)).status,409);
 assert.equal((await send(pendingAction('finish',f.input),secondToken)).status,409);
 const denial=await fetch('http://'+process.env.FIRESTORE_EMULATOR_HOST+'/v1/projects/'+projectId+'/databases/(default)/documents/v1SyntheticImportPending/'+teacher.uid,{headers:{Authorization:'Bearer '+secondToken}});
 assert.equal(denial.status,403,'Direct client cannot read even own private journal');
 assert.deepEqual(await getState(pendingAction('cancel',f.input),secondToken),{state:'cleared'});
 assert.equal((await journal.get()).exists,false);assert.equal((await tombstone.get()).exists,true);
 assert.equal((await send({action:'prepare',payload:f.input})).status,409,'Delayed stage cannot resurrect cancelled operation');
 assert.equal((await send(f.input)).status,409,'Delayed commit cannot resurrect cancelled operation');
 await empty(f);
 // New confirmed operation with distinct ID. Lose the first commit response
 // semantically (do not clear the journal) and resume under fresh sign-in.
 const input={...f.input,operationId:'SYN-journal-commit'},commitReceipt=f.work.collection('importReceipts').doc(input.operationId);
 await db.doc('portalConfig/student').set({enabled:false});
 assert.deepEqual(await getState({action:'prepare',payload:input}),{state:'prepared'});
 assert.deepEqual(await getState(input),{committed:2,replayed:false,portalSync:'retry-needed'});
 assert.equal((await commitReceipt.get()).exists,true);
 assert.deepEqual(await getState(status,secondToken),{state:'pending',payload:input,receiptExists:true});
 assert.equal((await send(pendingAction('cancel',input),secondToken)).status,409);
 assert.equal((await send(pendingAction('finish',input),secondToken)).status,409);
 await db.doc('portalConfig/student').set({enabled:true});
 assert.deepEqual(await getState(input,secondToken),{committed:2,replayed:true,portalSync:'acknowledged'});
 assert.deepEqual(await getState(pendingAction('finish',input),secondToken),{state:'cleared'});
 assert.deepEqual(await getState(status,secondToken),{state:'none'});
 assert.equal((await f.work.collection('importReceipts').get()).size,1);
 assert.equal((await f.work.collection('submissions').get()).size,2);
 assert.equal((await journal.get()).exists,false);
});

test('durable import journal: concurrent first commit and cancel cannot both succeed',async()=>{
 const f=await seed('journal-race',1),input={...f.input,operationId:'SYN-journal-race'};
 const {courseId,workId,roomId,subjectId,termId,maxScore,operationId}=input,scope={courseId,workId,roomId,subjectId,termId,maxScore};
 const send=body=>call(f,teacher.token,body,{sync:true});
 assert.equal((await send({action:'prepare',payload:input})).status,200);
 const [commit,cancel]=await Promise.all([send(input),send({action:'cancel',scope,operationId})]);
 assert.deepEqual([commit.status,cancel.status].sort(),[200,409]);
 const receipt=f.work.collection('importReceipts').doc(operationId);
 if(commit.status===200){
  assert.equal((await receipt.get()).exists,true);assert.equal((await f.work.collection('submissions').get()).size,1);
  const retry=await send(input);assert.equal(retry.status,200);
  assert.equal((await retry.json()).portalSync,'acknowledged');
  assert.equal((await send({action:'finish',scope,operationId})).status,200);
 }else{
  assert.equal((await receipt.get()).exists,false);assert.equal((await f.work.collection('submissions').get()).size,0);
  assert.equal((await send({action:'prepare',payload:input})).status,409);
 }
 assert.equal((await db.doc('v1SyntheticImportPending/'+teacher.uid).get()).exists,false);
});


// Safe stale-journal recovery: still emulator-only, never exposes old scores.
test('safe recovery: changed maximum requires current scope and exact owner; cancel is idempotent',async()=>{
 const f=await seed('stale-journal',2),g=await seed('stale-other',1);
 f.input.operationId='SYN-stale-uncommitted';g.input.operationId='SYN-stale-next';
 const {courseId,workId,roomId,subjectId,termId,maxScore,operationId}=f.input;
 const scope={courseId,workId,roomId,subjectId,termId,maxScore},newScope={...scope,maxScore:25};
 const journal=db.doc('v1SyntheticImportPending/'+teacher.uid);
 const tombstone=db.doc('v1SyntheticImportCancelled/'+teacher.uid+'/operations/'+operationId);
 const send=(body,token=teacher.token)=>call(f,token,body,{sync:true});
 const cancel={action:'cancel',scope,operationId};
 const recover={action:'cancel-stale',scope:newScope,operationId};
 assert.equal((await send({action:'prepare',payload:f.input})).status,200);
 await f.work.update({maxScore:25});
 const stale=await send({action:'pending',scope});assert.equal(stale.status,409);
 const current=await send({action:'pending',scope:newScope});assert.equal(current.status,200);
 assert.deepEqual(await current.json(),{state:'stale-cancellable',operationId},'Metadata only, no old grade payload');
 assert.equal((await send(cancel)).status,409);
 assert.equal((await send({...cancel,scope:newScope})).status,409);
 assert.equal((await send(f.input)).status,409);
 assert.equal((await send({action:'prepare',payload:g.input})).status,409);
 assert.equal((await send({...recover,operationId:'SYN-wrong'})).status,409);
 assert.equal((await send({...recover,scope})).status,409);
 assert.equal((await send({...recover,scope:(({courseId,workId,roomId,subjectId,termId,maxScore})=>({courseId,workId,roomId,subjectId,termId,maxScore}))(g.input)})).status,409);
 assert.equal((await send(recover,other.token)).status,403);
 await db.doc('profiles/'+other.uid).update({role:'admin'});
 try{
  const otherLookup=await send({action:'pending',scope:newScope},other.token);
  assert.equal(otherLookup.status,200);assert.deepEqual(await otherLookup.json(),{state:'none'});
  assert.equal((await send(recover,other.token)).status,409);
 }finally{await db.doc('profiles/'+other.uid).update({role:'teacher'});}
 await db.doc('profiles/'+teacher.uid).update({active:false});
 try{
  assert.equal((await send({action:'pending',scope:newScope})).status,403);
  assert.equal((await send(recover)).status,403);
 }finally{await db.doc('profiles/'+teacher.uid).update({active:true});}
 assert.equal((await journal.get()).exists,true);
 assert.equal((await tombstone.get()).exists,false);
 await empty(f);await empty(g);
 assert.equal((await f.work.collection('importReceipts').get()).size,0);
 const second=await fetch('http://'+process.env.FIREBASE_AUTH_EMULATOR_HOST+'/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+projectId,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'synthetic-teacher@example.test',password:'SyntheticOnly123!',returnSecureToken:true})});
 assert.equal(second.status,200);const {idToken,localId}=await second.json();assert.equal(localId,teacher.uid);
 const removed=await send(recover,idToken);assert.equal(removed.status,200);assert.deepEqual(await removed.json(),{state:'cleared'});
 const retry=await send(recover,idToken);assert.equal(retry.status,200);assert.deepEqual(await retry.json(),{state:'cleared'});
 const checked=await send({...recover,action:'check-stale'},idToken);assert.equal(checked.status,200);assert.deepEqual(await checked.json(),{state:'stale-cancellable',operationId});
 assert.equal((await journal.get()).exists,false);
 const proof=(await tombstone.get()).data();assert.equal(proof.reason,'max-score-changed');assert.deepEqual(proof.scope,scope);
 await f.work.update({maxScore:20});
 assert.equal((await send({action:'prepare',payload:f.input})).status,409);
 assert.equal((await send(f.input)).status,409);
 await empty(f);await empty(g);
 assert.equal((await f.work.collection('importReceipts').get()).size,0);
 assert.equal((await g.work.collection('importReceipts').get()).size,0);
});

test('safe reconciliation: stale committed receipt syncs current maximum atomically without changing grades',async()=>{
 const f=await seed('stale-committed',2);
 f.input.operationId='SYN-stale-committed';f.input.allowUpdates=true;f.input.rows[1].score=15;
 const {courseId,workId,roomId,subjectId,termId,maxScore,operationId}=f.input;
 const scope={courseId,workId,roomId,subjectId,termId,maxScore},newScope={...scope,maxScore:25};
 const [a,b]=f.input.rows.map(r=>r.id),sub=id=>f.work.collection('submissions').doc(id);
 const at=Timestamp.fromMillis(1000);
 await sub(b).set({studentId:b,submitted:true,score:7,updatedBy:teacher.uid,updatedAt:at});
 f.input.rows[1].expected={submitted:true,score:7,auditId:null,updatedAt:{seconds:at.seconds,nanoseconds:at.nanoseconds}};
 const term=id=>db.doc('studentPortalViews/SYN-stale-owner-'+id+'/terms/'+termId);
 const projection=id=>term(id).collection('works').doc(projectionWorkId(courseId,workId));
 for(const id of [a,b]){
  const uid='SYN-stale-owner-'+id;
  await db.doc('studentPortalOwners/'+id).set({studentId:id,uid});
  await db.doc('studentPortalBindings/'+uid).set({studentId:id,uid,active:true,credentialVersion:'0123456789abcdef0123456789abcdef'});
  await term(id).set({label:'Synthetic published term'});
 }
 const journal=db.doc('v1SyntheticImportPending/'+teacher.uid);
 const completion=db.doc('v1SyntheticImportReconciled/'+teacher.uid+'/operations/'+operationId);
 const send=(body,token=teacher.token)=>call(f,token,body,{sync:true});
 const cancel={action:'cancel-stale',scope:newScope,operationId},resolve={action:'reconcile-stale',scope:newScope,operationId},status={action:'pending',scope:newScope};
 await db.doc('portalConfig/student').set({enabled:false});
 assert.equal((await send({action:'prepare',payload:f.input})).status,200);
 const first=await send(f.input);assert.equal(first.status,200);
 assert.deepEqual(await first.json(),{committed:2,replayed:false,portalSync:'retry-needed'});
 const commitReceipt=f.work.collection('importReceipts').doc(operationId),receipt=(await commitReceipt.get()).data();assert.ok(receipt);
 const before=await Promise.all([a,b].map(async id=>(await sub(id).get()).data()));
 const audit=sub(b).collection('history').doc('import_'+operationId),auditBefore=(await audit.get()).data();assert.ok(auditBefore);
 await f.work.update({maxScore:25});
 assert.equal((await send({action:'pending',scope})).status,409);
 const current=await send(status);
 assert.equal(current.status,200);assert.deepEqual(await current.json(),{state:'stale-reconcilable',operationId});
 assert.equal((await send(cancel)).status,409);
 assert.equal((await send(f.input)).status,409);
 assert.equal((await send({...resolve,scope})).status,409);
 assert.equal((await send({...resolve,operationId:'SYN-wrong'})).status,409);
 assert.equal((await send(resolve,other.token)).status,403);
 await db.doc('profiles/'+other.uid).update({role:'admin'});
 try{assert.equal((await send(resolve,other.token)).status,409);}finally{await db.doc('profiles/'+other.uid).update({role:'teacher'});}
 assert.equal((await send(resolve)).status,503,'Portal disabled must not close the pending journal');
 assert.equal((await journal.get()).exists,true);assert.equal((await completion.get()).exists,false);
 assert.equal((await projection(a).get()).exists,false);assert.equal((await projection(b).get()).exists,false);
 // Reject out-of-range scores, later source edits, missing audits and withdrawal.
 await f.work.update({maxScore:10});
 const low={...scope,maxScore:10};const lowState=await send({action:'pending',scope:low});
 assert.deepEqual(await lowState.json(),{state:'stale-review'});assert.equal((await send({...resolve,scope:low})).status,409);
 await f.work.update({maxScore:25});
 const roster=db.doc('teachingAssignments/'+courseId+'/roster/'+b);
 const review=async()=>{const r=await send(status);assert.equal(r.status,200);assert.deepEqual(await r.json(),{state:'stale-review'});assert.equal((await send(resolve)).status,409);assert.equal((await journal.get()).exists,true);};
 await sub(b).update({score:14,updatedAt:Timestamp.now()});await review();await sub(b).set(before[1]);
 await audit.delete();await review();await audit.set(auditBefore);
 await roster.update({active:false});await review();await roster.update({active:true});
 await db.doc('portalConfig/student').set({enabled:true});
 // Invalid second projection makes the whole projection transaction fail;
 // neither the first projection nor the journal/proof can be partially written.
 const mark=f.work.collection('attendance').doc(b);await mark.set({studentId:b,status:'invalid'});
 assert.equal((await send(resolve)).status,503);
 assert.equal((await projection(a).get()).exists,false);assert.equal((await projection(b).get()).exists,false);
 assert.equal((await journal.get()).exists,true);assert.equal((await completion.get()).exists,false);
 await mark.delete();
 const result=await send(resolve);assert.equal(result.status,200);assert.deepEqual(await result.json(),{state:'reconciled'});
 assert.equal((await journal.get()).exists,false);assert.equal((await completion.get()).exists,true);
 assert.equal((await projection(a).get()).get('maxScore'),25);assert.equal((await projection(a).get()).get('score'),0);
 assert.equal((await projection(b).get()).get('maxScore'),25);assert.equal((await projection(b).get()).get('score'),15);
 const projectionRevision=(await projection(a).get()).updateTime;
 const check=await send({...resolve,action:'check-stale'});assert.equal(check.status,200);assert.deepEqual(await check.json(),{state:'stale-reconcilable',operationId});
 const retry=await send(resolve);assert.equal(retry.status,200);assert.deepEqual(await retry.json(),{state:'reconciled'});
 assert.ok((await projection(a).get()).updateTime.isEqual(projectionRevision),'Retry should not write projection twice');
 const denial=await fetch('http://'+process.env.FIRESTORE_EMULATOR_HOST+'/v1/projects/'+projectId+'/databases/(default)/documents/v1SyntheticImportReconciled/'+teacher.uid+'/operations/'+operationId,{headers:{Authorization:'Bearer '+teacher.token}});assert.equal(denial.status,403);
 assert.equal((await send(cancel)).status,409);
 await f.work.update({maxScore:20});
 assert.equal((await send({action:'prepare',payload:f.input})).status,409);
 assert.equal((await send(f.input)).status,409);
 assert.equal((await f.work.collection('importReceipts').get()).size,1);
 assert.deepEqual((await commitReceipt.get()).data(),receipt);
 assert.deepEqual(await Promise.all([a,b].map(async id=>(await sub(id).get()).data())),before);
 assert.deepEqual((await audit.get()).data(),auditBefore);
 assert.equal((await sub(b).collection('history').get()).size,1);
});

test('safe recovery: missing receipt with changed source or retained audit requires review',async()=>{
 const f=await seed('stale-source',1);
 f.input.operationId='SYN-stale-source';
 const {courseId,workId,roomId,subjectId,termId,maxScore,operationId}=f.input;
 const scope={courseId,workId,roomId,subjectId,termId,maxScore},newScope={...scope,maxScore:25};
 const journal=db.doc('v1SyntheticImportPending/'+teacher.uid);
 const row=f.work.collection('submissions').doc(f.input.rows[0].id);
 const audit=row.collection('history').doc('import_'+operationId);
 const send=body=>call(f,teacher.token,body,{sync:true});
 const recover={action:'cancel-stale',scope:newScope,operationId};
 assert.equal((await send({action:'prepare',payload:f.input})).status,200);
 await f.work.update({maxScore:25});
 for(const ref of [row,audit]){
  await ref.set({synthetic:true});
  const status=await send({action:'pending',scope:newScope});
  assert.equal(status.status,200);assert.deepEqual(await status.json(),{state:'stale-review'});
  assert.equal((await send(recover)).status,409);
  assert.equal((await journal.get()).exists,true);
  assert.deepEqual((await ref.get()).data(),{synthetic:true});
  await ref.delete(); // disposable fixture only
 }
 assert.equal((await send(recover)).status,200);
 assert.equal((await journal.get()).exists,false);
 assert.equal((await f.work.collection('importReceipts').get()).size,0);
 await empty(f);
});

 
// Dedicated encrypted evidence rehearsal. Only disposable emulator documents
// are removed to simulate lost immutable evidence; source scores never change.
import {randomBytes} from 'node:crypto';
import {captureImportEvidence,openImportEvidence,restoreImportEvidence} from '../scripts/v1-score-import-evidence.mjs';
test('encrypted operation evidence: exact receipt repair, tamper and changed source denial',async()=>{
 const f=await seed('encrypted-receipt',2),key=randomBytes(32);
 f.input.operationId='SYN-encrypted-receipt';
 const receipt=f.work.collection('importReceipts').doc(f.input.operationId);
 const send=body=>call(f,teacher.token,body,{sync:true});
 await db.doc('portalConfig/student').set({enabled:true});
 assert.equal((await send({action:'prepare',payload:f.input})).status,200);
 assert.equal((await send(f.input)).status,200);
 const {courseId,workId,roomId,subjectId,termId,maxScore,operationId}=f.input,scope={courseId,workId,roomId,subjectId,termId,maxScore};
 assert.equal((await send({action:'finish',scope,operationId})).status,200);
 const archive=await captureImportEvidence(db,teacher.uid,f.input,key);
 assert.ok(!JSON.stringify(archive).includes(f.input.rows[0].id));
 assert.throws(()=>openImportEvidence(archive,randomBytes(32)),/authentication/);
 const tampered={...archive,ciphertext:(archive.ciphertext[0]==='A'?'B':'A')+archive.ciphertext.slice(1)};
 await assert.rejects(restoreImportEvidence(db,tampered,key),/authentication/);
 const before=(await receipt.get()).data(),sub=f.work.collection('submissions').doc(f.input.rows[0].id),original=(await sub.get()).data();
 await receipt.delete();
 await sub.update({score:1});
 await assert.rejects(restoreImportEvidence(db,archive,key),/source or pending changed/);
 assert.equal((await receipt.get()).exists,false);
 await sub.set(original);
 assert.deepEqual(await restoreImportEvidence(db,archive,key),{created:1,replayed:false});
 assert.deepEqual(await restoreImportEvidence(db,archive,key),{created:0,replayed:true});
 assert.deepEqual((await receipt.get()).data(),before);
 assert.deepEqual((await sub.get()).data(),original);
 assert.equal((await send(f.input)).status,200);
 assert.equal((await receipt.get()).get('count'),2);
});
test('encrypted operation evidence: pending cannot resurrect; cancelled proof repair blocks delayed commit',async()=>{
 const f=await seed('encrypted-cancel'),key=randomBytes(32);
 f.input.operationId='SYN-encrypted-cancel';
 const {courseId,workId,roomId,subjectId,termId,maxScore,operationId}=f.input,scope={courseId,workId,roomId,subjectId,termId,maxScore};
 const send=body=>call(f,teacher.token,body,{sync:true});
 assert.equal((await send({action:'prepare',payload:f.input})).status,200);
 const staged=await captureImportEvidence(db,teacher.uid,f.input,key);
 assert.equal((await send({action:'cancel',scope,operationId})).status,200);
 await assert.rejects(restoreImportEvidence(db,staged,key),/source or pending changed/);
 const cancelled=await captureImportEvidence(db,teacher.uid,f.input,key);
 const proof=db.doc('v1SyntheticImportCancelled/'+teacher.uid+'/operations/'+operationId),original=(await proof.get()).data();
 await proof.delete();
 assert.deepEqual(await restoreImportEvidence(db,cancelled,key),{created:1,replayed:false});
 assert.deepEqual((await proof.get()).data(),original);
 assert.equal((await send({action:'prepare',payload:f.input})).status,409);
 assert.equal((await send(f.input)).status,409);
 await empty(f);
});

 
import {syncImportProjection} from '../lib/v1-score-import-server-emulator.ts';
test('import maintenance switch: default deny, pause prepared and committed operations, safe resume',async()=>{
 const f=await seed('maintenance'),control=db.doc('portalConfig/v1SyntheticScoreImport');
 f.input.operationId='SYN-maintenance';
 const receipt=f.work.collection('importReceipts').doc(f.input.operationId);
 const journal=db.doc('v1SyntheticImportPending/'+teacher.uid);
 const {courseId,workId,roomId,subjectId,termId,maxScore,operationId}=f.input,scope={courseId,workId,roomId,subjectId,termId,maxScore};
 const send=body=>call(f,teacher.token,body,{sync:true});
 const enabled={version:1,project:projectId,enabled:true,maintenance:false};
 process.env.V1_SCORE_IMPORT_EMULATOR_CONTROL_REQUIRED='true';
 try{
  await control.delete();
  assert.equal((await send({action:'prepare',payload:f.input})).status,503);
  assert.equal((await journal.get()).exists,false);
  await control.set({...enabled,project:'gradeflow-next'});
  assert.equal((await send({action:'prepare',payload:f.input})).status,503);
  await control.set(enabled);
  assert.equal((await send({action:'prepare',payload:f.input})).status,200);
  await control.update({maintenance:true});
  assert.equal((await send(f.input)).status,503);
  assert.equal((await send({action:'pending',scope})).status,503);
  assert.equal((await send({action:'cancel',scope,operationId})).status,503);
  assert.equal((await receipt.get()).exists,false);
  assert.equal((await f.work.collection('submissions').get()).size,0);
  assert.equal((await journal.get()).exists,true);
  await control.set(enabled);
  await db.doc('portalConfig/student').set({enabled:true});
  assert.equal((await send(f.input)).status,200);
  const saved=(await f.work.collection('submissions').doc(f.input.rows[0].id).get()).data();
  const committed=(await receipt.get()).data();
  await control.update({enabled:false});
  assert.equal((await send({action:'finish',scope,operationId})).status,503);
  assert.equal((await send(f.input)).status,503);
  await assert.rejects(syncImportProjection(app,teacher.uid,courseId,workId,f.input.rows[0].id,projectId),/import maintenance/);
  assert.deepEqual((await receipt.get()).data(),committed);
  await control.set(enabled);
  const retry=await send(f.input);
  assert.equal(retry.status,200);assert.equal((await retry.json()).replayed,true);
  assert.equal((await send({action:'finish',scope,operationId})).status,200);
  assert.deepEqual((await f.work.collection('submissions').doc(f.input.rows[0].id).get()).data(),saved);
  assert.deepEqual((await receipt.get()).data(),committed);
 }finally{
  delete process.env.V1_SCORE_IMPORT_EMULATOR_CONTROL_REQUIRED;
  await control.delete();
 }
});

 
import {captureImportInventory,restoreImportInventory,captureSegmentedImportInventory,repairSegmentedImportInventory} from '../scripts/v1-score-import-inventory.mjs';
import {commitServerImportEmulator,prepareImportJournal,clearImportJournal} from '../lib/v1-score-import-server-emulator.ts';
test('paused full import evidence inventory repairs completed receipt without original payload, preserves pending and cancellation',async()=>{
 const project='demo-gradeflow',isolated=initializeApp({projectId:project},'SYN-inventory-test'),store=getFirestore(isolated);
 const actor='SYN-inventory-teacher',courseId='SYN-inventory-course',workId='SYN-work',roomId='SYN-room',subjectId='SYN-eng',termId='SYN-term',id='SYN-inventory-student';
 const scope={courseId,workId,roomId,subjectId,termId,maxScore:20},work=store.doc('teachingAssignments/'+courseId+'/work/'+workId),sub=work.collection('submissions').doc(id);
 const input={...scope,operationId:'SYN-completed',allowUpdates:false,rows:[{id,score:0,expected:null}]};
 const receipt=work.collection('importReceipts').doc(input.operationId),pending=store.doc('v1SyntheticImportPending/'+actor),cancelled=store.doc('v1SyntheticImportCancelled/'+actor+'/operations/SYN-cancelled'),control=store.doc('portalConfig/v1SyntheticScoreImport');
 const key=randomBytes(32);
 try{
  await store.doc('profiles/'+actor).set({active:true,role:'teacher'});
  await store.doc('teachingAssignments/'+courseId).set({active:true,teacherUid:actor,roomId,subjectId,termId});
  await work.set({active:true,maxScore:20});
  await store.doc('students/'+id).set({active:true});
  await store.doc('teachingAssignments/'+courseId+'/roster/'+id).set({active:true,studentId:id});
  assert.deepEqual(await commitServerImportEmulator(isolated,actor,input,project),{committed:1,replayed:false});
  await clearImportJournal(isolated,actor,scope,'SYN-cancelled','cancel',project);
  const original=(await sub.get()).data(),r=(await receipt.get()).data(),proof=(await cancelled.get()).data();
  await prepareImportJournal(isolated,actor,{...input,operationId:'SYN-pending',allowUpdates:true,rows:[{id,score:1,expected:{submitted:true,score:0,auditId:null,updatedAt:{seconds:original.updatedAt.seconds,nanoseconds:original.updatedAt.nanoseconds}}}]},project);
  const staged=(await pending.get()).data();
  process.env.V1_SCORE_IMPORT_EMULATOR_CONTROL_REQUIRED='true';
  await assert.rejects(captureImportInventory(store,key),/explicit import pause/);
  await control.set({version:1,project,enabled:false,maintenance:true});
  const sealed=await captureImportInventory(store,key),decoded=openImportEvidence(sealed,key);
  assert.equal(decoded.evidence.length,3);
  assert.equal(decoded.evidence.filter(x=>x.path.includes('/importReceipts/')).length,1);
  assert.ok(!JSON.stringify(sealed).includes(id));
  await receipt.delete();await cancelled.delete();
  await pending.delete();
  await assert.rejects(restoreImportInventory(store,sealed,key),/pending confirmation missing/);
  assert.equal((await receipt.get()).exists,false);
  await pending.set(staged);
  await sub.update({score:2});
  await assert.rejects(restoreImportInventory(store,sealed,key),/academic source changed/);
  await sub.set(original);
  assert.deepEqual(await restoreImportInventory(store,sealed,key),{created:2,replayed:false,pending:1});
  assert.deepEqual(await restoreImportInventory(store,sealed,key),{created:0,replayed:true,pending:1});
  assert.deepEqual((await receipt.get()).data(),r);assert.deepEqual((await cancelled.get()).data(),proof);
  assert.deepEqual((await pending.get()).data(),staged);assert.deepEqual((await sub.get()).data(),original);
  // More than the previous 400-document cap, with actual paginated queries.
  const extra=Array.from({length:450},(_,i)=>store.doc('v1SyntheticImportCancelled/'+actor+'/operations/SYN-extra-'+String(i).padStart(4,'0')));
  const batch=store.batch();for(const ref of extra)batch.set(ref,proof);await batch.commit();
  await assert.rejects(captureImportInventory(store,key),/exceeds limit/);
  const segmented=await captureSegmentedImportInventory(store,key);
  assert.ok(segmented.chunks.length>=5);
  const manifest=openImportEvidence(segmented.manifest,key);
  assert.equal(manifest.evidenceCount,453);
  assert.ok(!JSON.stringify(segmented).includes(id));
  await assert.rejects(repairSegmentedImportInventory(store,{...segmented,chunks:segmented.chunks.slice(1)},key),/manifest/);
  await assert.rejects(repairSegmentedImportInventory(store,{...segmented,chunks:[segmented.chunks[1],segmented.chunks[0],...segmented.chunks.slice(2)]},key),/chunk mismatch/);
  await receipt.delete();await extra[0].delete();
  assert.deepEqual(await repairSegmentedImportInventory(store,segmented,key),{created:2,replayed:false,pending:1});
  assert.deepEqual(await repairSegmentedImportInventory(store,segmented,key),{created:0,replayed:true,pending:1});
  assert.deepEqual((await receipt.get()).data(),r);assert.deepEqual((await extra[0].get()).data(),proof);
  const remove=store.batch();for(const ref of extra.slice(0,401))remove.delete(ref);await remove.commit();
  await assert.rejects(repairSegmentedImportInventory(store,segmented,key),/atomic repair exceeds limit/);
  assert.equal((await extra[0].get()).exists,false);
  const reset=store.batch();for(const ref of extra.slice(0,401))reset.set(ref,proof);await reset.commit();
  await control.set({version:1,project,enabled:true,maintenance:false});
  await assert.rejects(restoreImportInventory(store,sealed,key),/explicit import pause/);
  await clearImportJournal(isolated,actor,scope,'SYN-pending','cancel',project);
  assert.deepEqual(await commitServerImportEmulator(isolated,actor,input,project),{committed:1,replayed:true});
  await assert.rejects(prepareImportJournal(isolated,actor,{...input,operationId:'SYN-cancelled'},project),/operation cancelled/);
 }finally{
  delete process.env.V1_SCORE_IMPORT_EMULATOR_CONTROL_REQUIRED;key.fill(0);
  await store.terminate();await deleteApp(isolated);
 }
});
