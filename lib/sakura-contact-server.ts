import type {Firestore,DocumentSnapshot} from 'firebase-admin/firestore';
import {contactChannels,emptyContact,parseContact,type Contact} from './sakura-contact.ts';
import {validStudentProjectionId} from './student-projection-document.ts';
export const contactPath='publicSchoolContact/teacher';
const allowed=(profile:DocumentSnapshot)=>profile.get('active')===true&&['admin','super_admin'].includes(profile.get('role'));
const revision=(snapshot:DocumentSnapshot)=>snapshot.updateTime?snapshot.updateTime.seconds+':'+snapshot.updateTime.nanoseconds:null;
function current(snapshot:DocumentSnapshot){return snapshot.exists?parseContact(snapshot.data()):emptyContact;}
export async function publicContact(db:Firestore){
 const row=current(await db.doc(contactPath).get());
 return row&&contactChannels.some(({key})=>row[key])?row:emptyContact;
}
export async function readContactSettings(db:Firestore,uid:string){
 if(!validStudentProjectionId(uid))return {status:403,body:{error:'Forbidden'}};
 return db.runTransaction(async tx=>{
  const profile=await tx.get(db.doc('profiles/'+uid));if(!allowed(profile))return {status:403,body:{error:'Forbidden'}};
  const snapshot=await tx.get(db.doc(contactPath)),contact=current(snapshot);
  return {status:200,body:{contact:contact??emptyContact,revision:revision(snapshot),repairRequired:contact===null}};
 },{readOnly:true});
}
export async function saveContactSettings(db:Firestore,uid:string,value:unknown,expected:unknown,repair=false){
 if(!validStudentProjectionId(uid))return {status:403,body:{error:'Forbidden'}};
 const contact=parseContact(value);
 if(!contact||(expected!==null&&(typeof expected!=='string'||!/^\d{1,12}:\d{1,9}$/.test(expected)))||(!contactChannels.some(({key})=>contact[key])&&(contact.name!==''||contact.hours!=='')))return {status:400,body:{error:'Invalid contact'}};
 const result=await db.runTransaction(async tx=>{
  const profile=await tx.get(db.doc('profiles/'+uid));if(!allowed(profile))return {status:403,body:{error:'Forbidden'}};
  const ref=db.doc(contactPath),snapshot=await tx.get(ref);
  if(revision(snapshot)!==expected||(!current(snapshot)&&!repair))return {status:409,body:{error:'Contact changed or repair confirmation required'}};
  tx.set(ref,contact);return {status:200,body:{saved:true}};
 });
 return result;
}
