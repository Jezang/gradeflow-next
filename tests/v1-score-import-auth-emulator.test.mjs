import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {handleSyntheticImport} from '../lib/v1-score-import-auth-emulator.ts';
assert.match(process.env.FIRESTORE_EMULATOR_HOST??'',/^127\.0\.0\.1:\d+$/);
assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST??'',/^127\.0\.0\.1:\d+$/);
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
 return handleSyntheticImport(options.app??app,new Request(options.url??'http://127.0.0.1/synthetic-import',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:typeof body==='string'?body:JSON.stringify(body)}));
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


// Cross-layer acceptance: real V1 CSV engine, authenticated test handler,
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
 // Test harness explicitly attaches the observed timestamp; production UI does not yet do this.
 const changes=preview.rows.filter(r=>r.status==='create'||r.status==='update').map(r=>({
  id:r.id,score:r.score,expected:r.expected===null?null:{...r.expected,updatedAt:{seconds:prior.updatedAt.seconds,nanoseconds:prior.updatedAt.nanoseconds}}
 }));
 const input={...f.input,allowUpdates:true,rows:changes};
 const result=await call(f,teacher.token,input);
 assert.equal(result.status,200);assert.deepEqual(await result.json(),{committed:2,replayed:false,portalSync:'not-attempted'});
 assert.equal((await sub(a).get()).get('score'),0);
 assert.equal((await sub(b).get()).get('score'),20);
 assert.equal((await sub(c).get()).exists,false);
 const saved=(await sub(b).get()).data(),receipt=(await f.receipt.get()).data();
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
 // Inject a denied sync AFTER the grade transaction. Retry only the projection.
 await db.doc('portalConfig/student').set({enabled:false});
 await assert.rejects(syncPublishedStudentWork(db,teacher.uid,courseId,workId,a),StudentSyncForbidden);
 assert.equal((await projected(uidA).get()).exists,false);
 assert.deepEqual((await sub(b).get()).data(),saved);
 await db.doc('portalConfig/student').set({enabled:true});
 await assert.rejects(syncPublishedStudentWork(db,other.uid,courseId,workId,a),StudentSyncForbidden);
 await syncPublishedStudentWork(db,teacher.uid,courseId,workId,a);
 await syncPublishedStudentWork(db,teacher.uid,courseId,workId,b);
 await syncPublishedStudentWork(db,teacher.uid,courseId,workId,a);
 assert.equal((await projected(uidA).get()).get('score'),0);
 assert.equal((await term(uidB).get()).exists,false);
 assert.equal((await projected(uidB).get()).exists,false);
 const published=await readVerifiedStudentScores(db,{uid:uidA,version},clock);
 assert.equal(published.terms[0].works[0].score,0);
 assert.equal(await readVerifiedStudentScores(db,{uid:uidA,version:'f'.repeat(32)},clock),null);
 assert.equal((await readVerifiedStudentScores(db,{uid:uidB,version},clock)).terms.length,0);
 assert.deepEqual((await f.receipt.get()).data(),receipt);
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
 await syncPublishedStudentWork(db,teacher.uid,courseId,workId,a);
 assert.equal((await projected(uidA).get()).exists,false);
 assert.equal((await sub(a).get()).get('score'),0);
});
