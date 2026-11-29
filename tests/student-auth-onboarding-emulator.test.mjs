import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {initializeApp as initializeAdmin,deleteApp as deleteAdmin} from 'firebase-admin/app';
import {getAuth as getAdminAuth} from 'firebase-admin/auth';
import {getFirestore as getAdminFirestore} from 'firebase-admin/firestore';
import {initializeApp,deleteApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,signInWithCustomToken,signOut} from 'firebase/auth';
import {getFirestore,connectFirestoreEmulator,doc,getDocFromServer,terminate} from 'firebase/firestore';
import {queueStudentOnboarding} from '../lib/student-onboarding-queue.ts';
import {issueStudentActivation} from '../lib/student-activation-issue.ts';
import {activatePendingStudent} from '../lib/student-activation-redeem.ts';
import {studentSignInBackend} from '../lib/student-sign-in-server.ts';
import {handleStudentSignIn} from '../lib/student-sign-in.ts';

const projectId='demo-gradeflow-auth';
function loopback(name){
 const match=/^(127\.0\.0\.1|localhost):([1-9]\d{0,4})$/.exec(process.env[name]??'');
 if(!match||Number(match[2])>65535)throw Error('Loopback emulator required: '+name);
 return {host:match[1],port:Number(match[2])};
}
const authHost=loopback('FIREBASE_AUTH_EMULATOR_HOST');
const storeHost=loopback('FIRESTORE_EMULATOR_HOST');
const adminApp=initializeAdmin({projectId},'activation-auth-emulator');
const db=getAdminFirestore(adminApp),auth=getAdminAuth(adminApp);
const clients=[];
after(async()=>{
 for(const client of clients){
  await signOut(client.auth).catch(()=>{});
  await terminate(client.db);
  await deleteApp(client.app);
 }
 await db.terminate();
 await deleteAdmin(adminApp);
});
function createClient(name){
 const app=initializeApp({projectId,apiKey:'demo-emulator-key',authDomain:projectId+'.firebaseapp.com'},name);
 const auth=getAuth(app),db=getFirestore(app);
 connectAuthEmulator(auth,'http://'+authHost.host+':'+authHost.port,{disableWarnings:true});
 connectFirestoreEmulator(db,storeHost.host,storeHost.port);
 const client={app,auth,db};clients.push(client);return client;
}
const backend=studentSignInBackend(auth,db);
const login=(studentNumber,password)=>handleStudentSignIn(backend,{studentNumber,password});
async function setup(sid,number){
 await db.doc('students/'+sid).set({code:number,name:'Synthetic student',active:true});
 assert.equal(await queueStudentOnboarding(db,sid,'synthetic-admin'),'queued');
 const issued=await issueStudentActivation(db,sid,'synthetic-admin');
 return {studentNumber:number,initialPassword:number,activationCode:issued.activationCode,newPassword:'Synthetic-'+number+'-passphrase'};
}
test('Auth and Firestore emulators: first activation, real custom-token sign-in, own-only scores',async()=>{
 await db.doc('portalConfig/student').set({enabled:true});
 const a=await setup('auth-demo-a','00092001'),b=await setup('auth-demo-b','00092002');
 assert.equal((await login(a.studentNumber,a.newPassword)).status,401);
 assert.equal(await activatePendingStudent(auth,db,a),'activated');
 assert.equal(await activatePendingStudent(auth,db,b),'activated');
 assert.equal(await activatePendingStudent(auth,db,a),'denied');
 assert.equal((await login(a.studentNumber,a.initialPassword)).status,400);
 assert.equal((await login(a.studentNumber,b.newPassword)).status,401);
 const loginA=await login(a.studentNumber,a.newPassword),loginB=await login(b.studentNumber,b.newPassword);
 assert.equal(loginA.status,200);assert.equal(loginB.status,200);
 const clientA=createClient('activation-client-a'),clientB=createClient('activation-client-b');
 const userA=(await signInWithCustomToken(clientA.auth,loginA.body.token)).user;
 const userB=(await signInWithCustomToken(clientB.auth,loginB.body.token)).user;
 assert.notEqual(userA.uid,userB.uid);
 assert.equal((await userA.getIdTokenResult()).signInProvider,'custom');
 assert.equal((await auth.getUser(userA.uid)).disabled,false);
 const term=uid=>'studentPortalViews/'+uid+'/terms/demo';
 const work=uid=>term(uid)+'/works/quiz';
 await db.doc(term(userA.uid)).set({label:'Synthetic term'});
 await db.doc(term(userB.uid)).set({label:'Synthetic term'});
 await db.doc(work(userA.uid)).set({score:19,maxScore:20});
 await db.doc(work(userB.uid)).set({score:12,maxScore:20});
 assert.equal((await getDocFromServer(doc(clientA.db,work(userA.uid)))).data().score,19);
 assert.equal((await getDocFromServer(doc(clientB.db,work(userB.uid)))).data().score,12);
 await assert.rejects(getDocFromServer(doc(clientA.db,work(userB.uid))),e=>e.code==='permission-denied');
 await assert.rejects(getDocFromServer(doc(clientB.db,work(userA.uid))),e=>e.code==='permission-denied');
});
