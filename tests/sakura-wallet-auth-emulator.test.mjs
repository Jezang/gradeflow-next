// Only run in the dedicated local Auth + Firestore emulator suite.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {openWalletEmulator,authorizedWalletOperation,sampleQr} from '../scripts/sakura-wallet-emulator.mjs';
const project='demo-gf-wallet-a17a0001';
function localEndpoint(name){
 const m=/^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(process.env[name]||'');
 if(!m||Number(m[2])<1||Number(m[2])>65535||process.env.VERCEL==='1')throw Error('Local emulator required: '+name);
 return m[1]+':'+m[2];
}
test('wallet accepts actual Auth Emulator ID tokens only for active bound students and assigned teachers',async()=>{
 const authHost=localEndpoint('FIREBASE_AUTH_EMULATOR_HOST');
 localEndpoint('FIRESTORE_EMULATOR_HOST');
 const connection=openWalletEmulator(project),db=connection.db;
 const authApp=initializeApp({projectId:project},'wallet-auth-rehearsal'),auth=getAuth(authApp);
 const sid='demo-1',uid='wallet-auth-student',tid='wallet-auth-teacher',other='wallet-auth-other';
 const course='teachingAssignments/demo-wallet-course';
 const password='fixture-only-pass-123';
 async function signIn(method,body){
  const response=await fetch('http://'+authHost+'/identitytoolkit.googleapis.com/v1/accounts:'+method+'?key=emulator-only',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,returnSecureToken:true}),redirect:'error'});
  assert.equal(response.status,200,'Auth Emulator sign-in failed');
  const data=await response.json();
  assert.equal(typeof data.idToken,'string');
  return data.idToken;
 }
 const act=(token,student,action)=>authorizedWalletOperation(db,auth,token,student,action);
 const qr={kind:'attendance',token:sampleQr,at:1000};
 const request={kind:'request',id:'request-auth-real-1',category:'before',points:1};
 const review={kind:'review',id:request.id,decision:'approved',reason:'Synthetic review'};
 try{
  await auth.createUser({uid});
  await auth.createUser({uid:tid,email:'teacher@wallet-demo.invalid',emailVerified:true,password});
  await auth.createUser({uid:other,email:'other@wallet-demo.invalid',emailVerified:true,password});
  const studentToken=await signIn('signInWithCustomToken',{token:await auth.createCustomToken(uid,{gradeflowStudentSession:'v1'})});
  const staleToken=await signIn('signInWithCustomToken',{token:await auth.createCustomToken(uid,{gradeflowStudentSession:'v0'})});
  const teacherToken=await signIn('signInWithPassword',{email:'teacher@wallet-demo.invalid',password});
  const otherToken=await signIn('signInWithPassword',{email:'other@wallet-demo.invalid',password});
  const verified=await auth.verifyIdToken(studentToken,true);
  assert.equal(verified.uid,uid);
  assert.equal(verified.firebase.sign_in_provider,'custom');
  assert.equal(verified.gradeflowStudentSession,'v1');
  const batch=db.batch();
  for(const [path,data] of [
   ['portalConfig/student',{enabled:true}],[course,{teacherUid:tid,active:true}],
   [course+'/roster/'+sid,{studentId:sid,active:true}],['students/'+sid,{active:true}],
   ['studentPortalBindings/'+uid,{uid,studentId:sid,active:true,credentialVersion:'v1',minAuthTime:0}],
   ['studentPortalOwners/'+sid,{uid,studentId:sid}],
   ['profiles/'+tid,{role:'teacher',active:true}],['profiles/'+other,{role:'teacher',active:true}]
  ])batch.set(db.doc(path),data);
  await batch.commit();
  await assert.rejects(act('invalid-token',sid,qr));
  await assert.rejects(act(staleToken,sid,qr));
  await assert.rejects(act(studentToken,'demo-2',qr));
  await assert.rejects(act(teacherToken,sid,qr));
  await act(studentToken,sid,qr);
  await act(studentToken,sid,request);
  await assert.rejects(act(studentToken,sid,review));
  await assert.rejects(act(otherToken,sid,review));
  await auth.updateUser(tid,{disabled:true});
  await assert.rejects(act(teacherToken,sid,review));
  await auth.updateUser(tid,{disabled:false});
  const renewedTeacher=await signIn('signInWithPassword',{email:'teacher@wallet-demo.invalid',password});
  await act(renewedTeacher,sid,review);
  const wallet=db.doc('sakuraWalletRehearsal/'+sid);
  assert.equal((await wallet.get()).get('balance'),0);
  assert.equal((await wallet.collection('requests').doc(request.id).get()).get('reviewer'),tid);
  await db.doc('studentPortalBindings/'+uid).update({credentialVersion:'v2'});
  await assert.rejects(act(studentToken,sid,qr));
  await db.doc('portalConfig/student').update({enabled:false});
  await assert.rejects(act(renewedTeacher,sid,review));
  assert.equal((await wallet.collection('events').get()).size,3);
 }finally{await connection.close();await deleteApp(authApp)}
});
