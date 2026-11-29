import {validateManifest} from './recovery-v2.mjs';
import {studentLoginAlias} from '../lib/student-login-identity.ts';
import {studentAliasKey} from '../lib/student-password.ts';

const ID=/^[A-Za-z0-9_-]{1,128}$/;
const validId=value=>typeof value==='string'&&ID.test(value);
const unavailable=()=>({status:'manual-review'});
async function findAuth(read){
 try{return await read()}catch(error){if(error?.code==='auth/user-not-found')return null;throw error}
}

// Diagnosis only. No credential, identity, binding, or projection is created or changed.
// An archive is evidence for manual review, not authorization to relink an identity.
export async function inspectStudentRecovery(db,auth,raw,studentId){
 if(!validId(studentId))throw Error('Invalid student record');
 const manifest=validateManifest(raw,db.projectId);
 const owner=manifest.rows.find(row=>row.path==='studentPortalOwners/'+studentId)?.data;
 if(!owner||owner.studentId!==studentId||!validId(owner.uid))return unavailable();
 const uid=owner.uid;
 const archived=manifest.rows.find(row=>row.path==='studentPortalBindings/'+uid)?.data;
 if(!archived||archived.uid!==uid||archived.studentId!==studentId)return unavailable();
 if(!archived.active)return {status:'archived-inactive'};
 const initial=await db.doc('students/'+studentId).get();
 const number=initial.get('code');
 if(!initial.exists||initial.get('active')!==true||typeof number!=='string'||!/^[0-9]{1,32}$/.test(number))return unavailable();
 const alias=studentLoginAlias(number),key=studentAliasKey(alias);
 const [student,currentOwner,binding,profile,verifier,reservation,request,roster,owners,bindings]=await db.runTransaction(async tx=>{
  const docs=await tx.getAll(
   db.doc('students/'+studentId),db.doc('studentPortalOwners/'+studentId),
   db.doc('studentPortalBindings/'+uid),db.doc('profiles/'+uid),
   db.doc('studentPortalLoginVerifiers/'+key),db.doc('studentPortalOnboardingAliases/'+key),
   db.doc('studentPortalOnboardingRequests/'+studentId));
  const roster=await tx.get(db.collection('students').where('code','==',number).limit(2));
  const owners=await tx.get(db.collection('studentPortalOwners').where('uid','==',uid).limit(2));
  const bindings=await tx.get(db.collection('studentPortalBindings').where('studentId','==',studentId).limit(2));
  return [...docs,roster,owners,bindings];
 },{readOnly:true});
 const match=snap=>snap.get('uid')===uid&&snap.get('studentId')===studentId;
 if(!student.exists||student.get('active')!==true||student.get('code')!==number||profile.exists||
    roster.size!==1||roster.docs[0].id!==studentId||
    (currentOwner.exists&&!match(currentOwner))||(binding.exists&&!match(binding))||
    owners.docs.some(doc=>doc.id!==studentId)||bindings.docs.some(doc=>doc.id!==uid)||
    (verifier.exists&&!match(verifier))||
    (reservation.exists&&reservation.get('studentId')!==studentId)||
    (request.exists&&(request.get('studentId')!==studentId||request.get('aliasKey')!==key)))return unavailable();
 if(binding.exists&&binding.get('active')!==true)return {status:'currently-inactive'};
 const [identity,aliasOwner]=await Promise.all([findAuth(()=>auth.getUser(uid)),findAuth(()=>auth.getUserByEmail(alias))]);
 if((identity&&(identity.uid!==uid||identity.email!==alias||Object.keys(identity.customClaims??{}).length!==0||
    identity.providerData.some(provider=>provider.providerId!=='password')))||
    (aliasOwner&&aliasOwner.uid!==uid)||Boolean(identity)!==Boolean(aliasOwner))return unavailable();
 if(!identity)return {status:'identity-missing'};
 if(!currentOwner.exists||!binding.exists)return {status:'mapping-missing'};
 const version=binding.get('credentialVersion');
 if(typeof version!=='string'||!/^[a-f0-9]{32}$/.test(version))return unavailable();
 if(identity.disabled||(request.get('authEnablePending')===true&&request.get('activationCredentialVersion')===version))return {status:'enable-unconfirmed'};
 if(!verifier.exists)return {status:'verifier-missing'};
 return {status:'intact-mapping'};
}
