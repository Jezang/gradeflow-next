import type {Firestore,DocumentSnapshot} from 'firebase-admin/firestore';
import {contactChannels,emptyContact,parseContact,validChannel,type Contact} from './sakura-contact.ts';
import {validStudentProjectionId} from './student-projection-document.ts';
export const contactPath='publicSchoolContact/teacher';
const allowed=(profile:DocumentSnapshot)=>profile.get('active')===true&&['admin','super_admin'].includes(profile.get('role'));
const revision=(snapshot:DocumentSnapshot)=>snapshot.updateTime?snapshot.updateTime.seconds+':'+snapshot.updateTime.nanoseconds:null;
function current(snapshot:DocumentSnapshot){return snapshot.exists?parseContact(snapshot.data()):emptyContact;}
export async function publicContact(db:Firestore,approval=process.env.SCHOOL_PUBLIC_CONTACT_APPROVALS_JSON){
 if(!approval)return emptyContact;
 let values:unknown;
 try{values=JSON.parse(approval)}catch{return emptyContact}
 if(!values||typeof values!=='object'||Array.isArray(values))return emptyContact;
 const approved=values as Record<string,unknown>;
 const entries=Object.entries(approved);
 if(!entries.length||entries.some(([name,value])=>{
  const channel=contactChannels.find(({key})=>key===name);
  return !channel||typeof value!=='string'||!value||!validChannel(channel.key,value);
 }))return emptyContact;

 const row=current(await db.doc(contactPath).get());
 if(!row)return emptyContact;
 const contact={...emptyContact};
 for(const {key} of contactChannels){
  if(Object.hasOwn(approved,key)&&approved[key]===row[key])contact[key]=row[key];
 }
 return contact;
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
