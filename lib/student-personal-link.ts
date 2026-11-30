import {createHash,randomBytes} from 'node:crypto';
import type {Firestore,DocumentReference,Query} from 'firebase-admin/firestore';
import {adminSourceAdapter} from './student-admin-source-adapter.ts';
import {readStudentProjectionSource} from './student-projection-source.ts';
import {planStudentProjection} from './student-projection-plan.ts';
import {publishedStudentSummary} from './student-published-results.ts';
import {validStudentProjectionId,validStudentProjectionLabel} from './student-projection-document.ts';
import {viewingWindowPath,viewingWindowStatus} from './student-viewing-window.ts';
export const validPersonalLink=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
const grantPath='studentPersonalScoreLinks/';
const indexPath='studentPersonalScoreLinkIndex/';
const configPath='portalConfig/student';
const adminProfile=(profile:{get:(key:string)=>unknown})=>profile.get('active')===true&&['admin','super_admin'].includes(String(profile.get('role')));
function windowVersion(value:unknown):string|null {
 return typeof value==='string'&&/^[a-f0-9]{32}$/.test(value)?value:null;
}
export async function changePersonalLink(db:Firestore,uid:string,number:string,action:'issue'|'revoke',clock=Date.now){
 if(!validStudentProjectionId(uid)||! /^[0-9]{1,32}$/.test(number))return null;
 const token=randomBytes(32).toString('hex');
 const digest=hash(token);
 return db.runTransaction(async tx=>{
  const [profile,config,window]=await tx.getAll(db.doc('profiles/'+uid),db.doc(configPath),db.doc(viewingWindowPath));
  if(!adminProfile(profile)||config.get('enabled')!==true)return null;
  const schedule=viewingWindowStatus(window.data(),clock());
  const storedVersion=windowVersion(window.get('version'));const version=storedVersion??randomBytes(16).toString('hex');
  if(action==='issue'&&(schedule.state==='closed'||schedule.closesAt===null))return null;
  const matches=await tx.get(db.collection('students').where('code','==',number).limit(2));
  if(matches.size!==1||matches.docs[0].get('active')!==true||!validStudentProjectionId(matches.docs[0].id))return null;
  const sid=matches.docs[0].id,index=db.doc(indexPath+sid),old=await tx.get(index),previous=old.get('hash');
  if(validPersonalLink(previous))tx.delete(db.doc(grantPath+previous));
  if(action==='revoke'){tx.delete(index);return {revoked:true};}
  if(schedule.closesAt===null)throw Error('Invalid schedule');
  // Upgrade old schedule documents inside the same authorized transaction.
  if(!storedVersion)tx.set(db.doc(viewingWindowPath),{version},{merge:true});
  tx.create(db.doc(grantPath+digest),{studentId:sid,version,expiresAt:schedule.closesAt});
  tx.set(index,{hash:digest});
  return {token,expiresAt:schedule.closesAt};
 });
}
export async function readPersonalLink(db:Firestore,token:string,termId?:string,clock=Date.now,statusOnly=false){
 if(!validPersonalLink(token)||(termId!==undefined&&!validStudentProjectionId(termId)))return null;
 const digest=hash(token);
 return db.runTransaction(async tx=>{
  const [config,window,grant]=await tx.getAll(db.doc(configPath),db.doc(viewingWindowPath),db.doc(grantPath+digest));
  const now=clock(),schedule=viewingWindowStatus(window.data(),now),version=windowVersion(window.get('version')),sid=grant.get('studentId'),expiresAt=grant.get('expiresAt');
  if(config.get('enabled')!==true||schedule.state!=='open'||!version||grant.get('version')!==version||typeof expiresAt!=='number'||!Number.isSafeInteger(expiresAt)||expiresAt<=now||schedule.closesAt===null||!validStudentProjectionId(sid))return null;
  const [student,index]=await tx.getAll(db.doc('students/'+sid),db.doc(indexPath+sid));
  if(student.get('active')!==true||index.get('hash')!==digest)return null;
  const expiry=Math.min(expiresAt,schedule.closesAt);
  if(statusOnly)return clock()<expiry?{expiresAt:expiry}:null;
  if(termId===undefined){
   const terms=await tx.get(db.collection('terms').limit(101));
   if(terms.size>100)throw Error('Too many terms');
   const items=terms.docs.map(doc=>{const label=doc.get('name');if(!validStudentProjectionId(doc.id)||!validStudentProjectionLabel(label))throw Error('Invalid term');return {id:doc.id,label}}).sort((a,b)=>b.id.localeCompare(a.id,'en',{numeric:true}));
   return clock()<expiry?{terms:items,expiresAt:expiry}:null;
  }
  const term=await tx.get(db.doc('terms/'+termId));if(!term.exists)return null;
  const source=adminSourceAdapter(db,{getDocument:ref=>tx.get(ref as DocumentReference),getDocuments:refs=>tx.getAll(...refs as DocumentReference[]),getQuery:query=>tx.get(query as unknown as Query)});
  const result=await readStudentProjectionSource(source,sid,termId);
  const works=planStudentProjection(sid,termId,result.rows);
  if(clock()>=expiry)return null;
  return {summary:publishedStudentSummary(works),works:works.map(({id,title,course,subjectName,score,maxScore,submitted,attendance,deadline,revisionDeadline})=>({id,title,subject:subjectName??course,subjectId:course,score,maxScore,submitted,deadline,revisionDeadline,...(attendance?{attendance}:{})})),standings:null,expiresAt:expiry};
 },{readOnly:true});
}
