import type {Firestore} from 'firebase-admin/firestore';
import {studentAliasKey} from './student-password.ts';
import {studentLoginAlias} from './student-login-identity.ts';
import {makeStudentActivation} from './student-activation.ts';

/** Admin-only caller. Issue an expiring private proof, never an Auth account.
 * A valid unexpired code cannot be silently replaced or retrieved. */
export async function issueStudentActivation(db:Firestore,studentId:string,actorUid:string){
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(studentId)||!actorUid)throw Error('Invalid request');
 const candidate=await makeStudentActivation();
 return db.runTransaction(async tx=>{
  const requestRef=db.doc('studentPortalOnboardingRequests/'+studentId);
  const activationRef=db.doc('studentPortalActivation/'+studentId);
  const [gate,student,request,owner,previous]=await tx.getAll(
   db.doc('portalConfig/student'),db.doc('students/'+studentId),requestRef,
   db.doc('studentPortalOwners/'+studentId),activationRef);
  const number=student.get('code');
  if(gate.get('enabled')!==true||student.get('active')!==true||typeof number!=='string'||
   !/^[0-9]{1,32}$/.test(number)||owner.exists||request.get('studentId')!==studentId||
   request.get('state')!=='pending')throw Error('Unavailable');
  const key=studentAliasKey(studentLoginAlias(number));
  const [reservation,credential,duplicates]=await Promise.all([
   tx.get(db.doc('studentPortalOnboardingAliases/'+key)),
   tx.get(db.doc('studentPortalLoginVerifiers/'+key)),
   tx.get(db.collection('students').where('code','==',number).limit(2)),
  ]);
  if(request.get('aliasKey')!==key||reservation.get('studentId')!==studentId||
   credential.exists||duplicates.size!==1||duplicates.docs[0].id!==studentId)throw Error('Unavailable');
  if(previous.exists&&(previous.get('state')!=='issued'||previous.get('studentId')!==studentId||
   previous.get('aliasKey')!==key||typeof previous.get('expiresAt')!=='number'||
   previous.get('expiresAt')>Date.now()))throw Error('Unavailable');
  if(candidate.record.expiresAt<=Date.now())throw Error('Expired');
  tx.set(activationRef,{...candidate.record,studentId,aliasKey:key,state:'issued',issuedBy:actorUid,issuedAt:Date.now()});
  return {studentId,activationCode:candidate.code,expiresAt:candidate.record.expiresAt};
 });
}
