import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDoc,updateDoc,deleteDoc,writeBatch,serverTimestamp} from 'firebase/firestore';
const host=process.env.FIRESTORE_EMULATOR_HOST;
if(!host||!/^(127\.0\.0\.1|localhost):\d+$/.test(host))throw Error('Local emulator required');
test('withdraw archived student only in chosen course and preserve history',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-gradeflow',firestore:{host:'127.0.0.1',port:Number(host.split(':').at(-1)),rules:readFileSync('firestore.rules','utf8')}});
 try{
  await env.clearFirestore();
  const sid='SYN-withdrawn',other='SYN-other',cid='SYN-course',previous='SYN-previous-course',name='Synthetic student';
  const roster=(d,c=cid,s=sid)=>doc(d,'teachingAssignments',c,'roster',s);
  const sub=d=>doc(d,'teachingAssignments',cid,'work','SYN-work','submissions',sid);
  const attendance=d=>doc(d,'teachingAssignments',cid,'work','SYN-work','attendance',sid);
  const mark={studentId:sid,status:'leave',updatedBy:'SYN-teacher'};
  const history=d=>doc(sub(d),'history','SYN-audit');
  const score={studentId:sid,score:8,submitted:true,updatedBy:'SYN-teacher',auditId:'SYN-audit'};
  const audit={beforeScore:7,afterScore:8,beforeSubmitted:true,afterSubmitted:true,actor:'SYN-teacher'};
  await env.withSecurityRulesDisabled(async c=>{
   const d=c.firestore();
   for(const [id,role] of [['SYN-owner','super_admin'],['SYN-admin','admin'],['SYN-teacher','teacher']])await setDoc(doc(d,'profiles',id),{role,active:true});
   await setDoc(doc(d,'students',sid),{code:sid,name,active:false});
   for(const [course,termId] of [[cid,'SYN-current'],[previous,'SYN-past']]){
    await setDoc(doc(d,'teachingAssignments',course),{teacherUid:'SYN-teacher',active:true,termId});
    await setDoc(roster(d,course),{studentId:sid,name,active:true});
   }
   await setDoc(doc(d,'students',other),{code:other,name:'Synthetic classmate',active:true});
   await setDoc(roster(d,cid,other),{studentId:other,name:'Synthetic classmate',active:true});
   await setDoc(doc(d,'teachingAssignments',cid,'work','SYN-work'),{active:true,maxScore:10});
   await setDoc(sub(d),score);await setDoc(attendance(d),mark);await setDoc(history(d),audit);
  });
  const owner=env.authenticatedContext('SYN-owner').firestore(),teacher=env.authenticatedContext('SYN-teacher').firestore(),admin=env.authenticatedContext('SYN-admin').firestore();
  await assertFails(updateDoc(roster(admin),{active:false}));
  await assertFails(updateDoc(roster(teacher),{active:false}));
  await assertFails(updateDoc(roster(owner,cid,other),{active:false}));
  await assertSucceeds(updateDoc(roster(owner),{active:false}));
  assert.equal((await getDoc(roster(owner))).data().active,false);
  assert.equal((await getDoc(roster(owner,previous))).data().active,true);
  assert.equal((await getDoc(roster(owner,cid,other))).data().active,true);
  assert.deepEqual((await getDoc(sub(owner))).data(),score);
  assert.deepEqual((await getDoc(history(owner))).data(),audit);
   assert.deepEqual((await getDoc(attendance(owner))).data(),mark);
   await env.withSecurityRulesDisabled(async context=>{
    const d=context.firestore();
    assert.deepEqual((await getDoc(doc(d,'students',sid))).data(),{code:sid,name,active:false});
    assert.deepEqual((await getDoc(doc(d,'students',other))).data(),{code:other,name:'Synthetic classmate',active:true});
   });
  const batch=writeBatch(teacher);
  batch.set(doc(sub(teacher),'history','SYN-new-audit'),{beforeScore:8,beforeSubmitted:true,afterScore:9,afterSubmitted:true,actor:'SYN-teacher',at:serverTimestamp()});
  batch.set(sub(teacher),{...score,score:9,auditId:'SYN-new-audit',updatedAt:serverTimestamp()});
  await assertFails(batch.commit());
  await assertFails(deleteDoc(roster(owner)));
  await assertFails(deleteDoc(sub(owner)));
  await assertFails(updateDoc(roster(owner),{active:true}));
  await assertSucceeds(updateDoc(doc(owner,'students',sid),{active:true}));
  await assertSucceeds(updateDoc(roster(owner),{active:true}));
  assert.deepEqual((await getDoc(sub(owner))).data(),score);
 }finally{await env.cleanup()}
});
