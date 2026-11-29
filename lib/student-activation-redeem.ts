import {createHash,randomBytes} from 'node:crypto';
import type {Auth} from 'firebase-admin/auth';
import type {Firestore} from 'firebase-admin/firestore';
import {parseStudentActivation,verifyStudentActivation,type ActivationVerifier} from './student-activation.ts';
import {studentLoginAlias} from './student-login-identity.ts';
import {studentAliasKey,hashStudentPassword} from './student-password.ts';
import {requireStudentIdentity,withStudentCredentialOperation} from './student-credential-server.ts';
import {studentSignInAttemptCount,studentSignInWindowMs,studentSignInAttemptsPerAccount,studentSignInAttemptsPerShard,studentSignInShardCount} from './student-sign-in.ts';

type Attempt=ActivationVerifier&{studentId:string};
type Result='activated'|'denied'|'limited'|'needs-review';

export async function activatePendingStudent(auth:Auth,db:Firestore,body:unknown):Promise<Result>{
 const input=parseStudentActivation(body);
 if(!input)return 'denied';
 const alias=studentLoginAlias(input.studentNumber),key=studentAliasKey(alias);
 const config=db.doc('portalConfig/student');
 const reservationRef=db.doc('studentPortalOnboardingAliases/'+key);
 const verifierRef=db.doc('studentPortalLoginVerifiers/'+key);
 const shardRef=db.doc('studentPortalActivationLimits/'+(Number.parseInt(key.slice(0,2),16)%studentSignInShardCount));
 const attempt=await db.runTransaction(async tx=>{
  const [gate,shard,reservation,credential]=await tx.getAll(config,shardRef,reservationRef,verifierRef);
  if(gate.get('enabled')!==true)return null;
  const bucket=Math.floor(Date.now()/studentSignInWindowMs);
  const count=studentSignInAttemptCount(shard.data(),bucket);
  if(count>=studentSignInAttemptsPerShard)return 'limited' as const;
  const sid=reservation.get('studentId');
  let record:Attempt|null=null;
  if(typeof sid==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(sid)&&!credential.exists){
   const ref=db.doc('studentPortalActivation/'+sid);
   const [proof,request,student,owner]=await tx.getAll(ref,db.doc('studentPortalOnboardingRequests/'+sid),db.doc('students/'+sid),db.doc('studentPortalOwners/'+sid));
   if(proof.get('state')==='issued'&&proof.get('studentId')===sid&&proof.get('aliasKey')===key&&
    request.get('state')==='pending'&&request.get('studentId')===sid&&request.get('aliasKey')===key&&
    student.get('active')===true&&student.get('code')===input.studentNumber&&!owner.exists){
    const attempts=studentSignInAttemptCount(proof.get('rate'),bucket);
    if(attempts>=studentSignInAttemptsPerAccount)return 'limited' as const;
    const salt=proof.get('salt'),hash=proof.get('hash'),expiresAt=proof.get('expiresAt');
    if(typeof salt==='string'&&typeof hash==='string'&&Number.isSafeInteger(expiresAt)){
     record={studentId:sid,salt,hash,expiresAt};
     tx.update(ref,{rate:{bucket,attempts:attempts+1}});
    }
   }
  }
  tx.set(shardRef,{bucket,attempts:count+1});
  return record;
 });
 if(attempt==='limited')return 'limited';
 if(!await verifyStudentActivation(input.activationCode,attempt??undefined)||!attempt)return 'denied';
 const sid=attempt.studentId;
 return withStudentCredentialOperation(db,sid,async()=>{
  const uid='student-'+createHash('sha256').update(sid).digest('hex');
  const requestRef=db.doc('studentPortalOnboardingRequests/'+sid);
  const proofRef=db.doc('studentPortalActivation/'+sid);
  const ownerRef=db.doc('studentPortalOwners/'+sid);
  const bindingRef=db.doc('studentPortalBindings/'+uid);
  const source=db.doc('students/'+sid);
  const profileRef=db.doc('profiles/'+uid);
  const check=async()=>{
   const [gate,student,request,proof,owner,binding,credential,reservation,profile,duplicates]=await Promise.all([
    config.get(),source.get(),requestRef.get(),proofRef.get(),ownerRef.get(),bindingRef.get(),verifierRef.get(),reservationRef.get(),profileRef.get(),
    db.collection('students').where('code','==',input.studentNumber).limit(2).get(),
   ]);
   return gate.get('enabled')===true&&student.get('active')===true&&student.get('code')===input.studentNumber&&
    request.get('state')==='pending'&&request.get('studentId')===sid&&request.get('aliasKey')===key&&
    proof.get('state')==='issued'&&proof.get('studentId')===sid&&proof.get('aliasKey')===key&&
    proof.get('salt')===attempt.salt&&proof.get('hash')===attempt.hash&&proof.get('expiresAt')===attempt.expiresAt&&
    Date.now()<attempt.expiresAt&&!owner.exists&&!binding.exists&&!credential.exists&&!profile.exists&&
    reservation.get('studentId')===sid&&duplicates.size===1&&duplicates.docs[0].id===sid;
  };
  if(!await check())return 'denied';
  // Firebase identity remains disabled until the single-use proof and new verifier commit.
  try{
   const existing=await requireStudentIdentity(auth,db,uid,alias);
   if(!existing.disabled||existing.providerData.length!==0||Object.keys(existing.customClaims??{}).length)return 'needs-review';
  }catch(error){
   if((error as {code?:string}).code!=='auth/user-not-found')return 'needs-review';
   await auth.createUser({uid,email:alias,disabled:true});
  }
  const password=await hashStudentPassword(input.newPassword);
  const credentialVersion=randomBytes(16).toString('hex');
  const committed=await db.runTransaction(async tx=>{
   const [gate,student,request,proof,owner,binding,credential,reservation,profile]=await tx.getAll(
    config,source,requestRef,proofRef,ownerRef,bindingRef,verifierRef,reservationRef,profileRef);
   const duplicates=await tx.get(db.collection('students').where('code','==',input.studentNumber).limit(2));
   if(gate.get('enabled')!==true||student.get('active')!==true||student.get('code')!==input.studentNumber||
    request.get('state')!=='pending'||request.get('studentId')!==sid||request.get('aliasKey')!==key||
    proof.get('state')!=='issued'||proof.get('studentId')!==sid||proof.get('aliasKey')!==key||
    proof.get('salt')!==attempt.salt||proof.get('hash')!==attempt.hash||proof.get('expiresAt')!==attempt.expiresAt||
    Date.now()>=attempt.expiresAt||owner.exists||binding.exists||credential.exists||profile.exists||
    reservation.get('studentId')!==sid||duplicates.size!==1||duplicates.docs[0].id!==sid)return false;
   tx.create(ownerRef,{studentId:sid,uid});
   tx.create(bindingRef,{studentId:sid,uid,active:true,credentialVersion});
   tx.create(verifierRef,{...password,studentId:sid,uid});
   tx.set(proofRef,{studentId:sid,aliasKey:key,state:'consumed',consumedAt:Date.now()});
   tx.update(requestRef,{state:'activated',activatedAt:Date.now(),authEnablePending:true,activationCredentialVersion:credentialVersion});
   tx.set(db.doc('studentPortalAccountAudit/'+uid),{actorUid:uid,studentId:sid,active:true,action:'activation',updatedAt:Date.now()});
   return true;
  });
  if(!committed)return 'denied';
  try{
   await auth.updateUser(uid,{disabled:false});
   const confirmed=await db.runTransaction(async tx=>{
    const [request,binding,owner]=await tx.getAll(requestRef,bindingRef,ownerRef);
    if(request.get('state')!=='activated'||request.get('studentId')!==sid||
     request.get('activationCredentialVersion')!==credentialVersion||
     binding.get('uid')!==uid||binding.get('studentId')!==sid||
     binding.get('credentialVersion')!==credentialVersion||binding.get('active')!==true||
     owner.get('studentId')!==sid||owner.get('uid')!==uid)return false;
    tx.update(requestRef,{authEnablePending:false,authEnabledAt:Date.now()});
    return true;
   });
   return confirmed?'activated':'needs-review';
  }catch{return 'needs-review'}
 });
}
