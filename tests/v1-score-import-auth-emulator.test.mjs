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
