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


import {createHash} from 'node:crypto';
import {studentCredentialBackend} from '../lib/student-credential-server.ts';
import {issueStudentCredential} from '../lib/student-credential-service.ts';
import {readOnboardingStatus} from '../lib/student-onboarding-status.ts';

test('Auth emulator: authorized recovery after incomplete activation preserves UID and scores',async()=>{
 const sid='auth-recovery-demo';
 const input=await setup(sid,'00092003');
 const uid='student-'+createHash('sha256').update(sid).digest('hex');
 const incompleteAuth={
  getUser:auth.getUser.bind(auth),createUser:auth.createUser.bind(auth),
  updateUser:async()=>{throw Error('Synthetic interruption before enabling the emulator identity')},
 };
 assert.equal(await activatePendingStudent(incompleteAuth,db,input),'needs-review');
 assert.equal((await auth.getUser(uid)).disabled,true);
 assert.equal(await readOnboardingStatus(db,sid),'needs-review');
 assert.equal((await login(input.studentNumber,input.newPassword)).status,401);
 const term='studentPortalViews/'+uid+'/terms/demo';
 const work=term+'/works/quiz';
 await db.doc(term).set({label:'Synthetic term'});
 await db.doc(work).set({score:17,maxScore:20});
 const recovery=studentCredentialBackend(auth,db);
 const recoveryInput={action:'recover',studentId:sid};
 const outsider=createClient('recovery-outsider');
 const outsiderUser=(await signInWithCustomToken(outsider.auth,await auth.createCustomToken('synthetic-outsider'))).user;
 await assert.rejects(issueStudentCredential(recovery,await outsiderUser.getIdToken(),recoveryInput),/Forbidden/);
 assert.equal((await auth.getUser(uid)).disabled,true);
 const admin=createClient('recovery-admin');
 const adminUid='synthetic-recovery-admin';
 await auth.createUser({uid:adminUid});
 await auth.setCustomUserClaims(adminUid,{admin:true});
 const adminUser=(await signInWithCustomToken(admin.auth,await auth.createCustomToken(adminUid))).user;
 const issued=await issueStudentCredential(recovery,await adminUser.getIdToken(),recoveryInput);
 assert.equal(issued.uid,uid);
 assert.notEqual(issued.password,input.newPassword);
 assert.equal((await auth.getUser(uid)).disabled,false);
 assert.equal(await readOnboardingStatus(db,sid),'active');
 assert.equal((await login(input.studentNumber,input.newPassword)).status,401);
 assert.equal(await activatePendingStudent(auth,db,input),'denied');
 const fresh=await login(input.studentNumber,issued.password);
 assert.equal(fresh.status,200);
 const student=createClient('recovery-student');
 assert.equal((await signInWithCustomToken(student.auth,fresh.body.token)).user.uid,uid);
 assert.equal((await getDocFromServer(doc(student.db,work))).data().score,17);
});


import {randomBytes} from 'node:crypto';
import {exportRecovery} from '../scripts/recovery-v2.mjs';
import {sealRecoveryArchive,openRecoveryArchive} from '../scripts/recovery-v2-sealed.mjs';
import {inspectStudentRecovery} from '../scripts/recovery-account-review.mjs';
import {studentLoginAlias} from '../lib/student-login-identity.ts';
import {studentAliasKey} from '../lib/student-password.ts';

test('encrypted account inventory diagnoses missing identity, missing mapping and conflicts without mutation',async()=>{
 const sid='auth-inventory-review-demo';
 const input=await setup(sid,'00092004');
 assert.equal(await activatePendingStudent(auth,db,input),'activated');
 const uid='student-'+createHash('sha256').update(sid).digest('hex');
 const owner=db.doc('studentPortalOwners/'+sid),binding=db.doc('studentPortalBindings/'+uid);
 const verifier=db.doc('studentPortalLoginVerifiers/'+studentAliasKey(studentLoginAlias(input.studentNumber)));
 const archive=await exportRecovery(db,[owner.path,binding.path]);
 const key=randomBytes(32);
 let manifest;
 try{manifest=openRecoveryArchive(sealRecoveryArchive(archive,db.projectId,key),db.projectId,key)}finally{key.fill(0)}
 const check=async status=>assert.deepEqual(await inspectStudentRecovery(db,auth,manifest,sid),{status});
 const originalOwner=(await owner.get()).data(),originalBinding=(await binding.get()).data();
 const originalVerifier=(await verifier.get()).data();
 await check('intact-mapping');
 await auth.updateUser(uid,{disabled:true});
 await check('enable-unconfirmed');
 assert.equal((await auth.getUser(uid)).disabled,true);
 await auth.updateUser(uid,{disabled:false});
 await binding.update({active:false});
 await check('currently-inactive');
 assert.equal((await binding.get()).get('active'),false);
 await binding.set(originalBinding);
 await verifier.delete();
 await check('verifier-missing');
 assert.equal((await verifier.get()).exists,false);
 await verifier.set(originalVerifier);
 await owner.delete();
 await check('mapping-missing');
 assert.equal((await owner.get()).exists,false);
 await owner.set({uid:'other-fictional-uid',studentId:sid});
 await check('manual-review');
 assert.equal((await owner.get()).get('uid'),'other-fictional-uid');
 await owner.set(originalOwner);
 await auth.setCustomUserClaims(uid,{admin:true});
 await check('manual-review');
 assert.equal((await auth.getUser(uid)).customClaims.admin,true);
 await auth.setCustomUserClaims(uid,null);
 await auth.deleteUser(uid);
 await check('identity-missing');
 await assert.rejects(auth.getUser(uid),e=>e.code==='auth/user-not-found');
 assert.deepEqual((await owner.get()).data(),originalOwner);
 assert.deepEqual((await binding.get()).data(),originalBinding);
 assert.deepEqual((await verifier.get()).data(),originalVerifier);
 await auth.createUser({uid:'inventory-alias-collision',email:studentLoginAlias(input.studentNumber),disabled:true});
 await check('manual-review');
 assert.equal((await auth.getUser('inventory-alias-collision')).disabled,true);
});


// Rehearsal only: the operator actions below are synthetic fixtures, not a
// supported relink API or permission to recover a hosted identity.
test('disabled-first identity loss rehearsal preserves scores and denies stale credentials and sessions',async()=>{
 const sid='auth-identity-loss-demo',otherSid='auth-identity-loss-other';
 const a=await setup(sid,'00092005'),b=await setup(otherSid,'00092006');
 assert.equal(await activatePendingStudent(auth,db,a),'activated');
 assert.equal(await activatePendingStudent(auth,db,b),'activated');
 const uid='student-'+createHash('sha256').update(sid).digest('hex');
 const otherUid='student-'+createHash('sha256').update(otherSid).digest('hex');
 const owner=db.doc('studentPortalOwners/'+sid),binding=db.doc('studentPortalBindings/'+uid);
 const verifier=db.doc('studentPortalLoginVerifiers/'+studentAliasKey(studentLoginAlias(a.studentNumber)));
 const oldClient=createClient('identity-loss-old'),otherClient=createClient('identity-loss-other');
 const oldLogin=await login(a.studentNumber,a.newPassword),otherLogin=await login(b.studentNumber,b.newPassword);
 assert.equal(oldLogin.status,200);assert.equal(otherLogin.status,200);
 await signInWithCustomToken(oldClient.auth,oldLogin.body.token);
 await signInWithCustomToken(otherClient.auth,otherLogin.body.token);
 const work=id=>'studentPortalViews/'+id+'/terms/demo/works/quiz';
 for(const [id,score] of [[uid,0],[otherUid,17]]){
  await db.doc('studentPortalViews/'+id+'/terms/demo').set({label:'Synthetic term'});
  await db.doc(work(id)).set({score,maxScore:20});
 }
 assert.equal((await getDocFromServer(doc(oldClient.db,work(uid)))).data().score,0);
 const originalBinding=(await binding.get()).data();
 const archive=await exportRecovery(db,[owner.path,binding.path]);
 const key=randomBytes(32);
 let manifest;
 try{manifest=openRecoveryArchive(sealRecoveryArchive(archive,projectId,key),projectId,key)}finally{key.fill(0)}
 await auth.deleteUser(uid);
 assert.deepEqual(await inspectStudentRecovery(db,auth,manifest,sid),{status:'identity-missing'});
 // In a quiesced recovery window, invalidate old sessions and remove the old
 // verifier before rebuilding even a disabled identity. Do not preserve passwords.
 const freeze=db.batch();
 freeze.update(binding,{active:false,credentialVersion:randomBytes(16).toString('hex')});
 freeze.delete(verifier);
 await freeze.commit();
 await assert.rejects(getDocFromServer(doc(oldClient.db,work(uid))),e=>e.code==='permission-denied'||e.code==='unauthenticated');
 assert.equal((await login(a.studentNumber,a.newPassword)).status,401);
 await auth.createUser({uid,email:studentLoginAlias(a.studentNumber),disabled:true});
 assert.equal((await auth.getUser(uid)).disabled,true);
 assert.deepEqual(await inspectStudentRecovery(db,auth,manifest,sid),{status:'currently-inactive'});
 assert.equal((await getDocFromServer(doc(otherClient.db,work(otherUid)))).data().score,17);
 // A test-only transition emulates separate identity/ownership approval. With
 // no verifier and a fresh version, the normal sign-in path remains closed.
 await binding.update({active:true,credentialVersion:randomBytes(16).toString('hex')});
 assert.equal((await login(a.studentNumber,a.newPassword)).status,401);
 await assert.rejects(getDocFromServer(doc(oldClient.db,work(uid))),e=>e.code==='permission-denied'||e.code==='unauthenticated');
 const admin=createClient('identity-loss-admin');
 const adminUid='synthetic-identity-loss-admin';
 await auth.createUser({uid:adminUid});
 await auth.setCustomUserClaims(adminUid,{admin:true});
 const adminUser=(await signInWithCustomToken(admin.auth,await auth.createCustomToken(adminUid))).user;
 const issued=await issueStudentCredential(studentCredentialBackend(auth,db),await adminUser.getIdToken(),{action:'recover',studentId:sid});
 assert.equal(issued.uid,uid);
 assert.notEqual((await binding.get()).get('credentialVersion'),originalBinding.credentialVersion);
 assert.equal((await login(a.studentNumber,a.newPassword)).status,401);
 const freshLogin=await login(a.studentNumber,issued.password);
 assert.equal(freshLogin.status,200);
 const fresh=createClient('identity-loss-fresh');
 await signInWithCustomToken(fresh.auth,freshLogin.body.token);
 assert.equal((await getDocFromServer(doc(fresh.db,work(uid)))).data().score,0);
 assert.equal((await getDocFromServer(doc(otherClient.db,work(otherUid)))).data().score,17);
 await assert.rejects(getDocFromServer(doc(fresh.db,work(otherUid))),e=>e.code==='permission-denied');
 await assert.rejects(getDocFromServer(doc(otherClient.db,work(uid))),e=>e.code==='permission-denied');
 await assert.rejects(getDocFromServer(doc(oldClient.db,work(uid))),e=>e.code==='permission-denied'||e.code==='unauthenticated');
});
