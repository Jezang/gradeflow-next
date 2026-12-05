import {after,test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {contactPath,publicContact,readContactSettings,saveContactSettings} from '../lib/sakura-contact-server.ts';
import {emptyContact} from '../lib/sakura-contact.ts';
assert.match(process.env.FIRESTORE_EMULATOR_HOST??'',/^(127\.0\.0\.1|localhost):\d+$/);
const app=initializeApp({projectId:'demo-gradeflow'},'contact-settings');const db=getFirestore(app);after(()=>deleteApp(app));
test('authorized admin contact lifecycle, public allowlist, stale writes, invalid data repair',async()=>{
 const batch=db.batch();for(const [id,value] of Object.entries({'contact-owner':{active:true,role:'super_admin'},'contact-admin':{active:true,role:'admin'},'contact-teacher':{active:true,role:'teacher'},'contact-inactive':{active:false,role:'admin'}}))batch.set(db.doc('profiles/'+id),value);await batch.commit();
 const ref=db.doc(contactPath),owner='contact-owner';
 assert.deepEqual(await publicContact(db),emptyContact);
 const first=await readContactSettings(db,owner);assert.equal(first.status,200);assert.deepEqual(first.body,{contact:emptyContact,revision:null,repairRequired:false});
 const value={...emptyContact,name:'Synthetic teacher',hours:'Office hours',email:'office@example.com',line:'https://lin.ee/Personal123',phone:'+66812345678'};
 const approved=JSON.stringify({email:'office@example.com',phone:'+6620000000'});
 for(const id of ['contact-teacher','contact-inactive','contact-student','missing']){assert.equal((await readContactSettings(db,id)).status,403);assert.equal((await saveContactSettings(db,id,value,null)).status,403)}
 assert.equal((await saveContactSettings(db,owner,{...value,form:'https://evil.example'},null)).status,400);
 assert.equal((await saveContactSettings(db,owner,{...value,privateToken:'private'},null)).status,400);
 assert.equal((await saveContactSettings(db,owner,{...emptyContact,name:'Hidden'},null)).status,400);
 assert.equal((await saveContactSettings(db,owner,value,null)).status,200);
 assert.deepEqual(await publicContact(db),emptyContact);
 assert.deepEqual(await publicContact(db,approved),{...emptyContact,email:'office@example.com'});
 for(const invalid of ['not json','[]','{}','null','{"email":false}','{"email":"bad"}','{"name":"Synthetic teacher"}']){
  assert.deepEqual(await publicContact(db,invalid),emptyContact);
 }
 assert.equal((await saveContactSettings(db,owner,emptyContact,null)).status,409);
 const current=await readContactSettings(db,'contact-admin');assert.equal(current.status,200);
 assert.equal((await saveContactSettings(db,'contact-admin',emptyContact,current.body.revision)).status,200);assert.deepEqual(await publicContact(db),emptyContact);
 await ref.set({...value,privateToken:'do-not-expose'});
 assert.deepEqual(await publicContact(db,approved),emptyContact);
 const damaged=await readContactSettings(db,owner);assert.equal(damaged.body.repairRequired,true);assert.deepEqual(damaged.body.contact,emptyContact);
 assert.equal((await saveContactSettings(db,owner,value,damaged.body.revision,false)).status,409);
 assert.equal((await saveContactSettings(db,owner,value,damaged.body.revision,true)).status,200);assert.deepEqual((await ref.get()).data(),value);
});
