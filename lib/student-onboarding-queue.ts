import type {Firestore} from 'firebase-admin/firestore';
import {studentLoginAlias} from './student-login-identity.ts';
import {studentAliasKey} from './student-password.ts';

export type OnboardingQueueResult = 'queued' | 'already-queued' | 'existing-account' | 'needs-review';

/** Queue metadata only. No Auth user, password, binding or access grant is created. */
export async function queueStudentOnboarding(db:Firestore, studentId:string, actorUid:string):Promise<OnboardingQueueResult> {
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(studentId)||!actorUid) return 'needs-review';
 return db.runTransaction(async tx=>{
  const source=db.doc('students/'+studentId);
  const ownerRef=db.doc('studentPortalOwners/'+studentId);
  const requestRef=db.doc('studentPortalOnboardingRequests/'+studentId);
  const [gate,student,owner,request]=await tx.getAll(db.doc('portalConfig/student'),source,ownerRef,requestRef);
  const code=student.get('code');
  if(gate.get('enabled')!==true||student.get('active')!==true||typeof code!=='string'||!/^[0-9]{1,32}$/.test(code))return 'needs-review';
  const alias=studentLoginAlias(code);
  const key=studentAliasKey(alias);
  const aliasRef=db.doc('studentPortalOnboardingAliases/'+key);
  const [verifier,reservation,duplicates]=await Promise.all([
   tx.get(db.doc('studentPortalLoginVerifiers/'+key)),
   tx.get(aliasRef),
   tx.get(db.collection('students').where('code','==',code).limit(2)),
  ]);
  if(duplicates.size!==1||duplicates.docs[0].id!==studentId)return 'needs-review';
  if(owner.exists||verifier.exists){
   if(owner.exists&&verifier.exists&&owner.get('studentId')===studentId&&
      typeof owner.get('uid')==='string'&&owner.get('uid')===verifier.get('uid')&&
      verifier.get('studentId')===studentId)return 'existing-account';
   return 'needs-review';
  }
  if(request.exists||reservation.exists){
   return request.exists&&reservation.exists&&request.get('studentId')===studentId&&
    request.get('aliasKey')===key&&request.get('state')==='pending'&&
    reservation.get('studentId')===studentId?'already-queued':'needs-review';
  }
  tx.create(requestRef,{studentId,aliasKey:key,state:'pending',requestedBy:actorUid,requestedAt:Date.now()});
  tx.create(aliasRef,{studentId});
  return 'queued';
 });
}
