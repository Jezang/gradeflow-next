import assert from 'node:assert/strict';
import {test} from 'node:test';
import {spawn} from 'node:child_process';
import {generateKeyPairSync} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {initializeApp as initAdmin,deleteApp as deleteAdmin} from 'firebase-admin/app';
import {getAuth as adminAuth} from 'firebase-admin/auth';
import {getFirestore as adminFirestore} from 'firebase-admin/firestore';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithCustomToken,signOut} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc,getDocFromServer,terminate} from 'firebase/firestore';
import {queueStudentOnboarding} from '../lib/student-onboarding-queue.ts';
import {issueStudentActivation} from '../lib/student-activation-issue.ts';
import {activatePendingStudent} from '../lib/student-activation-redeem.ts';

const projectId='demo-gradeflow';
if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9099'||process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080')throw Error('Exact loopback emulators required');
const root='http://127.0.0.1:3199';
const post=(path,body,token)=>fetch(root+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
const login=(studentNumber,password)=>post('/api/student/sign-in',{studentNumber,password});
const change=(token,currentPassword,newPassword)=>post('/api/student/change-password',{currentPassword,newPassword},token);

test('HTTP password change in local Next development and Firebase emulators', {timeout:180000}, async()=>{
 const tmp=await mkdtemp(join(tmpdir(),'gradeflow-password-test-'));
 let child,app,db;
 const clients=[];
 try{
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
  const keyFile=join(tmp,'emulator-only.json');
  await writeFile(keyFile,JSON.stringify({type:'service_account',project_id:projectId,client_email:'emulator-only@'+projectId+'.iam.gserviceaccount.com',private_key:privateKey}),{mode:0o600});
  app=initAdmin({projectId},'password-http-test');
  db=adminFirestore(app);
  const auth=adminAuth(app);
  await db.doc('portalConfig/student').set({enabled:true});
  const students=[];
  for(const number of ['00093001','00093002']){
   const sid='password-test-'+number;
   await db.doc('students/'+sid).set({code:number,active:true,name:'Fictional learner'});
   assert.equal(await queueStudentOnboarding(db,sid,'synthetic-admin'),'queued');
   const proof=await issueStudentActivation(db,sid,'synthetic-admin');
   const password='Synthetic-'+number+'-original';
   assert.equal(await activatePendingStudent(auth,db,{studentNumber:number,initialPassword:number,activationCode:proof.activationCode,newPassword:password}),'activated');
   students.push({number,password});
  }
  child=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port','3199'],{
   detached:true,stdio:'ignore',
   env:{...process.env,VERCEL:'0',VERCEL_ENV:'',NODE_ENV:'development',
    NEXT_PUBLIC_STUDENT_PORTAL_DEMO_EMULATORS:'true',NEXT_PUBLIC_STUDENT_PORTAL_ENABLED:'true',
    STUDENT_PORTAL_SERVER_ENABLED:'true',STUDENT_PORTAL_PROJECT_ID:projectId,
    GOOGLE_APPLICATION_CREDENTIALS:keyFile,NEXT_TELEMETRY_DISABLED:'1'},
  });
  let ready=false;
  for(let i=0;i<60;i++){
   if(child.exitCode!==null)throw Error('Local Next server exited');
   try{const response=await change(null,'Synthetic-original','Synthetic-replacement');if(response.status===401){ready=true;break}}catch{}
   await delay(1000);
  }
  assert.equal(ready,true,'Local endpoint must be ready and require authentication');
  async function client(student,name){
   const response=await login(student.number,student.password);
   assert.equal(response.status,200);
   const token=(await response.json()).token;
   const clientApp=initializeApp({projectId,apiKey:projectId,authDomain:projectId+'.firebaseapp.com'},name);
   const auth=getAuth(clientApp),store=getFirestore(clientApp);
   connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
   connectFirestoreEmulator(store,'127.0.0.1',8080);
   clients.push({app:clientApp,auth,store});
   const user=(await signInWithCustomToken(auth,token)).user;
   return {user,store};
  }
  const [a,b]=students;
  const ca=await client(a,'password-test-a'),cb=await client(b,'password-test-b');
  const tokenA=await ca.user.getIdToken(),tokenB=await cb.user.getIdToken();
  const term='studentPortalViews/'+ca.user.uid+'/terms/demo';
  const work=term+'/works/quiz';
  await db.doc(term).set({label:'Synthetic'});
  await db.doc(work).set({score:18,maxScore:20});
  assert.equal((await getDocFromServer(doc(ca.store,work))).data().score,18);
  const replacement='Synthetic-new-password-2026';
  assert.equal((await change(tokenA,'wrong-password',replacement)).status,403);
  assert.equal((await change(tokenB,a.password,replacement)).status,403);
  assert.equal((await change(tokenA,a.password,a.password)).status,400);
  const updated=await change(tokenA,a.password,replacement);
  assert.equal(updated.status,200);
  assert.equal((await updated.json()).ok,true);
  assert.equal((await login(a.number,a.password)).status,401);
  assert.equal((await login(b.number,b.password)).status,200);
  await assert.rejects(getDocFromServer(doc(ca.store,work)),error=>error.code==='permission-denied'||error.code==='unauthenticated');
  const stale=await change(tokenA,replacement,'Synthetic-other-password');
  assert.ok([401,403].includes(stale.status));
  const fresh=await client({...a,password:replacement},'password-test-fresh');
  assert.equal(fresh.user.uid,ca.user.uid);
  assert.equal((await getDocFromServer(doc(fresh.store,work))).data().score,18);
 }finally{
  if(child?.pid){try{process.kill(-child.pid,'SIGTERM')}catch{}}
  for(const c of clients){await signOut(c.auth).catch(()=>{});await terminate(c.store);await deleteApp(c.app)}
  if(db)await db.terminate();
  if(app)await deleteAdmin(app);
  await rm(tmp,{recursive:true,force:true});
 }
});
