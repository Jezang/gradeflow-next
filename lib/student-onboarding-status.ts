import type {Firestore} from 'firebase-admin/firestore';
import {studentLoginAlias} from './student-login-identity.ts';
import {studentAliasKey} from './student-password.ts';

export type OnboardingStatus='not-queued'|'pending'|'code-issued'|'code-expired'|'active'|'needs-review'|'inactive';

/** Read-only operational status; never returns secrets, UID, verifier or activation code. */
export async function readOnboardingStatus(db:Firestore,sid:string):Promise<OnboardingStatus>{
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(sid))return 'needs-review';
 return db.runTransaction(async tx=>{
  const [student,request,proof,owner]=await tx.getAll(
   db.doc('students/'+sid),db.doc('studentPortalOnboardingRequests/'+sid),
   db.doc('studentPortalActivation/'+sid),db.doc('studentPortalOwners/'+sid));
  if(!student.exists||student.get('active')!==true)return 'inactive';
  const number=student.get('code');
  if(typeof number!=='string'||!/^[0-9]{1,32}$/.test(number))return 'needs-review';
  const key=studentAliasKey(studentLoginAlias(number));
  const [credential,reservation]=await tx.getAll(db.doc('studentPortalLoginVerifiers/'+key),db.doc('studentPortalOnboardingAliases/'+key));
  if(owner.exists||credential.exists){
   const uid=owner.get('uid');
   if(typeof uid!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(uid)||owner.get('studentId')!==sid||
    credential.get('uid')!==uid||credential.get('studentId')!==sid)return 'needs-review';
   const binding=await tx.get(db.doc('studentPortalBindings/'+uid));
   const version=binding.get('credentialVersion');
   if(binding.get('uid')!==uid||binding.get('studentId')!==sid||typeof version!=='string'||!/^[a-f0-9]{32}$/.test(version))return 'needs-review';
   if(binding.get('active')!==true)return 'inactive';
   if(request.get('authEnablePending')===true&&request.get('activationCredentialVersion')===version)return 'needs-review';
   return 'active';
  }
  if(!request.exists&&!reservation.exists&&!proof.exists)return 'not-queued';
  if(request.get('studentId')!==sid||request.get('aliasKey')!==key||request.get('state')!=='pending'||reservation.get('studentId')!==sid)return 'needs-review';
  if(!proof.exists)return 'pending';
  const expiry=proof.get('expiresAt');
  if(proof.get('studentId')!==sid||proof.get('aliasKey')!==key||proof.get('state')!=='issued'||!Number.isSafeInteger(expiry))return 'needs-review';
  return expiry>Date.now()?'code-issued':'code-expired';
 });
}
