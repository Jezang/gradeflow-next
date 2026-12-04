import {restoreMissingAcademicDraft} from '../lib/academic-recovery-firestore.ts';
import {planAcademicRecovery} from '../lib/academic-recovery.ts';
import {loadAssessment,saveAssessment} from '../lib/assessment-firestore.ts';
import {loadBonus,saveBonus} from '../lib/bonus-firestore.ts';
import {loadPreset,savePreset} from '../lib/assessment-preset-firestore.ts';
import {loadGradingProfile,saveGradingProfile} from '../lib/grading-profile-firestore.ts';
import {loadWorkCategory,saveWorkCategory} from '../lib/assignment-memory-firestore.ts';
import {blankAssessment} from '../lib/assessment-review.ts';
import {defaultGradingProfile} from '../lib/grading-profile.ts';
import {inspectBackup,compareBackup} from '../lib/backup.ts';
import {savedAssessmentSgsPlan} from '../lib/assessment-sgs-review.ts';
import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,writeBatch,serverTimestamp,collection,getDocs,updateDoc,query,where,Timestamp,deleteDoc} from 'firebase/firestore';
let env;
before(async()=>{env=await initializeTestEnvironment({projectId:'demo-gradeflow',firestore:{rules:readFileSync('firestore.rules','utf8')}});await env.clearFirestore();await env.withSecurityRulesDisabled(async c=>{for(const [id,role] of [['owner','super_admin'],['admin','admin'],['teacher','teacher']])await setDoc(doc(c.firestore(),'profiles',id),{role,active:true});});});
after(async()=>{await env?.cleanup()});
const db=(uid,verified=true)=>env.authenticatedContext(uid,{email:uid+'@example.com',email_verified:verified}).firestore();
const request=()=>({name:'Test Teacher',email:'candidate@example.com',status:'pending',createdAt:serverTimestamp()});
test('anonymous and teacher cannot read student data; admin can add valid record',async()=>{await assertFails(getDocs(collection(env.unauthenticatedContext().firestore(),'students')));await assertFails(getDocs(collection(db('teacher'),'students')));await assertSucceeds(setDoc(doc(db('admin'),'students','S1'),{code:'S1',name:'Example only',active:true,createdAt:serverTimestamp()}));await assertFails(setDoc(doc(db('admin'),'students','S2'),{code:'wrong',name:'Example',active:true,createdAt:serverTimestamp()}));});
test('verified registration, no privilege escalation, atomic owner approval',async()=>{await assertFails(setDoc(doc(db('candidate',false),'teacherRequests','candidate'),request()));await assertSucceeds(setDoc(doc(db('candidate'),'teacherRequests','candidate'),request()));await assertFails(setDoc(doc(db('candidate'),'profiles','candidate'),{role:'super_admin',active:true}));await assertFails(updateDoc(doc(db('admin'),'teacherRequests','candidate'),{status:'approved',reviewedAt:serverTimestamp()}));await assertFails(updateDoc(doc(db('owner'),'teacherRequests','candidate'),{status:'approved',reviewedAt:serverTimestamp()}));const owner=db('owner');const batch=writeBatch(owner);batch.set(doc(owner,'profiles','candidate'),{role:'teacher',active:true,name:'Test Teacher',email:'candidate@example.com'});batch.update(doc(owner,'teacherRequests','candidate'),{status:'approved',reviewedAt:serverTimestamp()});await assertSucceeds(batch.commit());await assertSucceeds(getDoc(doc(db('candidate'),'profiles','candidate')));await assertFails(getDoc(doc(db('candidate'),'students','S1')));await assertFails(updateDoc(doc(db('candidate'),'profiles','candidate'),{role:'admin'}));});

test('owner can suspend teacher but cannot change role; teaching reads scoped',async()=>{const owner=db('owner'),admin=db('admin'),teacher=db('teacher');for(const [kind,id] of [['rooms','R1'],['subjects','ENG'],['terms','T1']])await assertSucceeds(setDoc(doc(admin,kind,id),{code:id,name:id,active:true,createdAt:serverTimestamp()}));const ref=doc(admin,'teachingAssignments','teacher__R1__ENG__T1');await assertSucceeds(setDoc(ref,{teacherUid:'teacher',roomId:'R1',subjectId:'ENG',termId:'T1',active:true,createdAt:serverTimestamp()}));await assertSucceeds(getDoc(doc(teacher,'teachingAssignments',ref.id)));await assertFails(getDoc(doc(db('candidate'),'teachingAssignments',ref.id)));await assertFails(updateDoc(doc(admin,'profiles','teacher'),{active:false}));await assertFails(updateDoc(doc(owner,'profiles','teacher'),{role:'admin'}));await assertSucceeds(updateDoc(doc(owner,'profiles','teacher'),{active:false}));await assertFails(getDoc(doc(teacher,'teachingAssignments',ref.id)));await assertSucceeds(updateDoc(doc(owner,'profiles','teacher'),{active:true}));await assertSucceeds(updateDoc(ref,{active:false}));});

test('course roster and submission boundaries',async()=>{const admin=db('admin'),teacher=db('teacher'),other=db('candidate');await assertSucceeds(setDoc(doc(admin,'subjects','ENG2'),{code:'ENG2',name:'English 2',active:true,createdAt:serverTimestamp()}));const base='teacher__R1__ENG2__T1';await assertSucceeds(setDoc(doc(admin,'teachingAssignments',base),{teacherUid:'teacher',roomId:'R1',subjectId:'ENG2',termId:'T1',active:true,createdAt:serverTimestamp()}));const roster=d=>doc(d,'teachingAssignments',base,'roster','S1');await assertFails(setDoc(roster(teacher),{studentId:'S1',name:'Example only',active:true}));await assertSucceeds(setDoc(roster(admin),{studentId:'S1',name:'Example only',active:true}));await assertSucceeds(getDoc(roster(teacher)));await assertFails(getDoc(roster(other)));const work=d=>doc(d,'teachingAssignments',base,'work','W1');const payload={title:'Test work',maxScore:10,createdBy:'teacher',createdAt:serverTimestamp(),active:true};await assertFails(setDoc(work(other),{...payload,createdBy:'candidate'}));await assertSucceeds(setDoc(work(teacher),payload));const sub=(d,id='S1')=>doc(d,'teachingAssignments',base,'work','W1','submissions',id);const result={studentId:'S1',submitted:true,score:10,updatedBy:'teacher',updatedAt:serverTimestamp()};await assertFails(setDoc(sub(teacher),{...result,score:11}));await assertFails(setDoc(sub(teacher,'unknown'),{...result,studentId:'unknown'}));await assertFails(setDoc(sub(other),{...result,updatedBy:'candidate'}));await assertSucceeds(setDoc(sub(teacher),result));await assertFails(getDoc(sub(other)));await assertSucceeds(getDoc(sub(admin)));await assertSucceeds(updateDoc(doc(admin,'teachingAssignments',base),{active:false}));await assertFails(setDoc(sub(teacher),{...result,score:9}));});

test('admin can teach under same UID; profile name changes cannot elevate privileges',async()=>{const owner=db('owner'),admin=db('admin'),teacher=db('teacher');await assertSucceeds(updateDoc(doc(owner,'profiles','owner'),{name:'Owner Teacher'}));await assertSucceeds(updateDoc(doc(teacher,'profiles','teacher'),{name:'Teacher Name'}));await assertFails(updateDoc(doc(teacher,'profiles','teacher'),{name:'Fake',role:'admin'}));const payload={teacherUid:'owner',roomId:'R1',subjectId:'ENG',termId:'T1',active:true,createdAt:serverTimestamp()};await assertFails(setDoc(doc(admin,'teachingAssignments','owner__R1__ENG__T1'),payload));await assertSucceeds(setDoc(doc(owner,'teachingAssignments','owner__R1__ENG__T1'),payload));await assertSucceeds(setDoc(doc(admin,'teachingAssignments','admin__R1__ENG__T1'),{...payload,teacherUid:'admin'}));});
test('grade edits and cancellation require matching immutable audit record',async()=>{const owner=db('owner'),teacher=db('teacher'),base='owner__R1__ENG__T1';await assertSucceeds(setDoc(doc(owner,'teachingAssignments',base,'roster','S1'),{studentId:'S1',name:'Example only',active:true}));await assertSucceeds(setDoc(doc(owner,'teachingAssignments',base,'work','W1'),{title:'Grade test',maxScore:10,createdBy:'owner',createdAt:serverTimestamp(),active:true}));const ref=doc(owner,'teachingAssignments',base,'work','W1','submissions','S1');const initial={studentId:'S1',score:8,submitted:true,updatedBy:'owner',updatedAt:serverTimestamp()};await assertSucceeds(setDoc(ref,initial));await assertFails(updateDoc(ref,{score:9,updatedAt:serverTimestamp()}));const h=doc(ref,'history','h1');const audit={beforeScore:8,beforeSubmitted:true,afterScore:9,afterSubmitted:true,actor:'owner',at:serverTimestamp()};await assertFails(setDoc(h,audit));let batch=writeBatch(owner);batch.set(h,audit);batch.set(ref,{...initial,score:9,auditId:'h1',updatedAt:serverTimestamp()});await assertSucceeds(batch.commit());await assertFails(updateDoc(h,{afterScore:10}));await assertFails(getDoc(doc(teacher,'teachingAssignments',base,'work','W1','submissions','S1','history','h1')));batch=writeBatch(owner);batch.set(doc(ref,'history','h2'),{beforeScore:9,beforeSubmitted:true,afterScore:null,afterSubmitted:false,actor:'owner',at:serverTimestamp()});batch.set(ref,{...initial,score:null,submitted:false,auditId:'h2',updatedAt:serverTimestamp()});await assertSucceeds(batch.commit());await assertFails(updateDoc(ref,{score:9,submitted:true,auditId:'h1',updatedAt:serverTimestamp()}));});

test('legacy archive is owner-only, immutable and bounds scores',async()=>{const owner=db('owner'),admin=db('admin'),teacher=db('teacher'),cid='owner__R1__ENG__T1';const ref=d=>doc(d,'legacyArchives',cid,'assignments','a123');const header={title:'Legacy',maxScore:10,due:'',level:'M2',room:'5',subject:'ENG',studentCount:1,recordCount:1,createdBy:'owner',createdAt:serverTimestamp()};await assertFails(setDoc(ref(admin),{...header,createdBy:'admin'}));await assertSucceeds(setDoc(ref(owner),header));await assertFails(getDoc(ref(teacher)));await assertFails(getDoc(ref(admin)));await assertFails(updateDoc(ref(owner),{maxScore:20}));const child=d=>doc(ref(d),'students','S1');const row={name:'Example only',level:'M2',room:'5',subject:'ENG',no:'1',record:{studentId:'S1',submitted:true,score:0,status:'submitted',note:'original',originalTs:123}};await assertFails(setDoc(child(owner),{...row,record:{...row.record,score:11}}));await assertFails(setDoc(child(admin),row));await assertSucceeds(setDoc(child(owner),row));await assertSucceeds(getDoc(child(owner)));await assertFails(getDoc(child(teacher)));await assertFails(updateDoc(child(owner),{name:'changed'}));});

test('staged legacy import requires owner and exact archive; activation locks import and audit preserves original',async()=>{const owner=db('owner'),teacher=db('teacher'),admin=db('admin'),cid='owner__R1__ENG__T1',wid='legacy_a123';const work=d=>doc(d,'teachingAssignments',cid,'work',wid),sub=d=>doc(work(d),'submissions','S1');const payload={title:'Legacy',maxScore:10,legacyId:'a123',legacyDue:'',createdBy:'owner',createdAt:serverTimestamp(),active:false,importPending:true};await assertFails(setDoc(work(admin),{...payload,createdBy:'admin'}));await assertSucceeds(setDoc(work(owner),payload));const legacy={studentId:'S1',submitted:true,score:0,status:'submitted',note:'original',originalTs:123};const row={studentId:'S1',score:0,submitted:true,legacy,updatedBy:'owner',updatedAt:serverTimestamp()};await assertFails(setDoc(sub(owner),{...row,score:1}));await assertFails(setDoc(sub(teacher),{...row,updatedBy:'teacher'}));await assertSucceeds(setDoc(sub(owner),row));await assertFails(updateDoc(work(admin),{active:true,importPending:false}));await assertSucceeds(updateDoc(work(owner),{active:true,importPending:false}));await assertFails(setDoc(sub(owner),row));const history=doc(sub(owner),'history','legacyEdit');let batch=writeBatch(owner);batch.set(history,{beforeScore:0,beforeSubmitted:true,afterScore:2,afterSubmitted:true,actor:'owner',at:serverTimestamp()});batch.set(sub(owner),{...row,score:2,legacy:{...legacy,note:'changed'},auditId:'legacyEdit',updatedAt:serverTimestamp()});await assertFails(batch.commit());batch=writeBatch(owner);batch.set(history,{beforeScore:0,beforeSubmitted:true,afterScore:2,afterSubmitted:true,actor:'owner',at:serverTimestamp()});batch.set(sub(owner),{...row,score:2,auditId:'legacyEdit',updatedAt:serverTimestamp()});await assertSucceeds(batch.commit());});

test('LINE rate slots are create-only, current and account scoped',async()=>{const owner=db('owner'),teacher=db('teacher');const bucket=Math.floor(Date.now()/30000);const slot=(d,uid,n)=>doc(d,'lineRate',uid,'slots',String(n));await assertFails(setDoc(slot(teacher,'owner',bucket),{uid:'owner',bucket}));await assertFails(setDoc(slot(owner,'owner',bucket-10),{uid:'owner',bucket:bucket-10}));await assertFails(setDoc(slot(owner,'owner',bucket+10),{uid:'owner',bucket:bucket+10}));const current=Math.floor(Date.now()/30000);await assertSucceeds(setDoc(slot(owner,'owner',current),{uid:'owner',bucket:current}));await assertFails(setDoc(slot(owner,'owner',current),{uid:'owner',bucket:current}));await assertFails(getDoc(slot(owner,'owner',current)));});

test('portal projections remain inaccessible directly under the current release rules', async () => {
  const uid = 'synthetic-portal-student';
  const projection = { uid, role: 'student', active: true, studentId: 'synthetic-student', results: [] };
  await env.withSecurityRulesDisabled((context) =>
    setDoc(doc(context.firestore(), 'portalViews', uid), projection),
  );
  for (const client of [env.unauthenticatedContext().firestore(), db(uid), db('other-portal-user'), db('owner')]) {
    await assertFails(getDoc(doc(client, 'portalViews', uid)));
    await assertFails(getDocs(collection(client, 'portalViews')));
    await assertFails(setDoc(doc(client, 'portalViews', uid), { ...projection, active: false }));
  }
});

test('advisor scope, deadline and attendance writes are separated from scoring',async()=>{
 const owner=db('owner'),teacher=db('teacher'),other=db('candidate'),admin=db('admin');
 const cid='teacher__R1__ENG2__T1',wid='trackingW',student='S1';
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await updateDoc(doc(d,'teachingAssignments',cid),{active:true});await setDoc(doc(d,'rooms','R2'),{code:'R2',name:'R2',active:true});await setDoc(doc(d,'teachingAssignments','outsideTracking'),{teacherUid:'teacher',roomId:'R2',subjectId:'ENG2',termId:'T1',active:true});});
 const work=d=>doc(d,'teachingAssignments',cid,'work',wid),att=d=>doc(work(d),'attendance',student),sub=d=>doc(work(d),'submissions',student),grant=d=>doc(d,'advisorAssignments','candidate','rooms','R1');
 await assertSucceeds(setDoc(work(teacher),{title:'Tracking',maxScore:10,active:true,createdBy:'teacher',createdAt:serverTimestamp()}));
 const due=Timestamp.fromMillis(100000),later=Timestamp.fromMillis(200000);
 const changes={deadline:due,revisionDeadline:later,deadlineUpdatedBy:'teacher',deadlineUpdatedAt:serverTimestamp()};
 await assertFails(updateDoc(work(teacher),{...changes,revisionDeadline:Timestamp.fromMillis(0)}));
 await assertSucceeds(updateDoc(work(teacher),changes));await assertFails(updateDoc(work(other),{...changes,deadlineUpdatedBy:'candidate'}));
 const payload={studentId:student,status:'leave',updatedBy:'teacher',updatedAt:serverTimestamp()};
 await assertSucceeds(setDoc(att(teacher),payload));await assertFails(setDoc(att(other),{...payload,updatedBy:'candidate'}));await assertFails(setDoc(att(teacher),{...payload,status:'bad'}));
 await assertFails(getDoc(work(other)));await assertFails(setDoc(grant(other),{roomId:'R1',active:true,updatedBy:'candidate',updatedAt:serverTimestamp()}));
 await assertFails(setDoc(grant(admin),{roomId:'R1',active:true,updatedBy:'admin',updatedAt:serverTimestamp()}));
 await assertSucceeds(setDoc(grant(owner),{roomId:'R1',active:true,updatedBy:'owner',updatedAt:serverTimestamp()}));
 await assertSucceeds(getDoc(work(other)));await assertSucceeds(getDoc(att(other)));await assertSucceeds(getDocs(query(collection(other,'teachingAssignments'),where('roomId','==','R1'),where('active','==',true))));
 await assertFails(getDoc(doc(other,'teachingAssignments','outsideTracking')));await assertFails(setDoc(att(other),{...payload,updatedBy:'candidate'}));
 await assertFails(setDoc(sub(other),{studentId:student,submitted:true,score:10,updatedBy:'candidate',updatedAt:serverTimestamp()}));
 await assertSucceeds(setDoc(sub(teacher),{studentId:student,submitted:true,score:0,updatedBy:'teacher',updatedAt:serverTimestamp()}));
 await assertSucceeds(getDoc(sub(other)));await assertFails(setDoc(att(teacher),payload));
 await assertSucceeds(setDoc(grant(owner),{roomId:'R1',active:false,updatedBy:'owner',updatedAt:serverTimestamp()}));await assertFails(getDoc(work(other)));
});

test('student identities cannot read or forge bindings, enrollments or another student projection while gated',async()=>{
 const a='synthetic-a',b='synthetic-b';
 await env.withSecurityRulesDisabled(async c=>{
  for(const uid of [a,b]){
   await setDoc(doc(c.firestore(),'studentBindings',uid),{uid,studentId:uid,active:true});
   await setDoc(doc(c.firestore(),'portalViews',uid),{uid,studentId:uid,role:'student',active:true,results:[]});
  }
  await setDoc(doc(c.firestore(),'studentEnrollments','synthetic-enrollment'),{studentId:b,termId:'demo',roomId:'demo',no:1});
 });
 for(const uid of [a,b]){
  const d=db(uid);
  for(const target of [a,b]){
   await assertFails(getDoc(doc(d,'studentBindings',target)));
   await assertFails(getDoc(doc(d,'portalViews',target)));
   await assertFails(setDoc(doc(d,'studentBindings',target),{uid,studentId:target,active:true}));
  }
  await assertFails(getDoc(doc(d,'studentEnrollments','synthetic-enrollment')));
  await assertFails(getDocs(collection(d,'studentEnrollments')));
  await assertFails(getDocs(collection(d,'students')));
 }
});

test('student projection is default-off, own-only, read-only and revocable',async()=>{
 const path=['studentPortalViews','portal-u1','terms','T1','works','W1'];
 const termPath=path.slice(0,4);
 const seed=async(fn)=>env.withSecurityRulesDisabled(c=>fn(c.firestore()));
 const work={id:'W1',course:'Synthetic subject',title:'Synthetic work',maxScore:10,score:0,submitted:true,deadline:null,revisionDeadline:null};
 const binding={uid:'portal-u1',studentId:'portal-s1',active:true,credentialVersion:'test-version-1'};
 const owner={studentId:'portal-s1',uid:'portal-u1'};
 await seed(async d=>{
  await setDoc(doc(d,...path),work);
  await setDoc(doc(d,...termPath),{label:'Synthetic term'});
  await setDoc(doc(d,'studentPortalBindings','portal-u1'),binding);
  await setDoc(doc(d,'studentPortalOwners','portal-s1'),owner);
  await setDoc(doc(d,'students','portal-s1'),{active:true});
 });
 const sessionClaims={firebase:{sign_in_provider:'custom'},gradeflowStudentSession:'test-version-1'};
 const studentSession=(uid,claims={})=>env.authenticatedContext(uid,{...sessionClaims,...claims}).firestore();
 const own=studentSession('portal-u1'),other=studentSession('portal-u2');
 await assertFails(getDoc(doc(own,...path)));
 await seed(d=>setDoc(doc(d,'portalConfig','student'),{enabled:true}));
 try{
  const ownResult=await assertSucceeds(getDoc(doc(own,...path)));
  if(ownResult.data()?.score!==0)throw Error('Published zero score was lost');
  await assertSucceeds(getDocs(collection(own,...path.slice(0,3))));
  await assertFails(getDocs(collection(db('portal-u1'),...path.slice(0,3))));
  await assertFails(getDoc(doc(studentSession('portal-u1',{gradeflowStudentSession:'old-version'}),...path)));
  await assertFails(getDoc(doc(studentSession('portal-u1',{firebase:{sign_in_provider:'password'}}),...path)));
  await assertFails(getDocs(collection(other,...path.slice(0,3))));
  await assertFails(updateDoc(doc(own,...termPath),{label:'changed'}));
  await assertSucceeds(getDocs(collection(own,...path.slice(0,-1))));
  await seed(d=>updateDoc(doc(d,'students','portal-s1'),{active:false}));
  await assertFails(getDocs(collection(own,...path.slice(0,3))));
  await assertFails(getDoc(doc(own,...path)));
  await seed(d=>updateDoc(doc(d,'students','portal-s1'),{active:true}));
  await assertFails(getDoc(doc(other,...path)));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),...path)));
  await assertFails(updateDoc(doc(own,...path),{score:10}));
  await assertFails(deleteDoc(doc(own,...path)));
  await assertFails(setDoc(doc(own,...path.slice(0,-1),'w2'),{...work,id:'w2'}));
  await assertFails(getDocs(collection(db('owner'),...path.slice(0,-1))));
  await assertFails(updateDoc(doc(own,'portalConfig','student'),{enabled:false}));
  await assertFails(setDoc(doc(other,'studentPortalBindings','portal-u2'),{studentId:'portal-s1',active:true}));
  await assertFails(getDoc(doc(own,'studentPortalBindings','portal-u1')));
  await seed(d=>updateDoc(doc(d,'studentPortalOwners','portal-s1'),{uid:'portal-u2'}));
  await assertFails(getDoc(doc(own,...path)));
  await seed(async d=>{
   await setDoc(doc(d,'studentPortalOwners','portal-s1'),owner);
   await setDoc(doc(d,'studentPortalBindings','portal-u1'),{...binding,minAuthTime:100});
  });
  const oldSession=studentSession('portal-u1',{auth_time:99});
  const newSession=studentSession('portal-u1',{auth_time:100});
  await assertFails(getDoc(doc(oldSession,...path)));
  await assertSucceeds(getDoc(doc(newSession,...path)));
  await seed(d=>setDoc(doc(d,'studentPortalBindings','portal-u1'),{...binding,credentialVersion:'test-version-2',minAuthTime:100}));
  const rotatedSession=studentSession('portal-u1',{auth_time:100,gradeflowStudentSession:'test-version-2'});
  await assertFails(getDoc(doc(newSession,...path)));
  await assertSucceeds(getDoc(doc(rotatedSession,...path)));
  await seed(d=>deleteDoc(doc(d,...termPath)));
  await assertFails(getDoc(doc(rotatedSession,...path)));
  await assertFails(getDocs(collection(rotatedSession,...path.slice(0,-1))));
  await seed(async d=>{
   await setDoc(doc(d,...termPath),{label:'Synthetic term'});
   await setDoc(doc(d,'studentPortalBindings','portal-u1'),{...binding,active:false});
  });
  await assertFails(getDoc(doc(own,...path)));
 }finally{await seed(d=>setDoc(doc(d,'portalConfig','student'),{enabled:false}))}
});

test('public teacher contact is explicitly scoped, validated and admin-only writable',async()=>{
 const path=['publicSchoolContact','teacher'];
 const data={name:'School contact',hours:'08:00–16:00',line:'https://lin.ee/Test123',email:'teacher@example.com',form:'https://forms.gle/Test123',phone:''};
 const admin=db('admin'), teacher=db('teacher'), anon=env.unauthenticatedContext().firestore();
 await assertFails(setDoc(doc(teacher,...path),data));
 await assertFails(setDoc(doc(anon,...path),data));
 await assertSucceeds(setDoc(doc(admin,...path),data));
 await assertSucceeds(getDoc(doc(anon,...path)));
 await assertFails(getDocs(collection(anon,'publicSchoolContact')));
 await assertFails(setDoc(doc(admin,...path),{...data,line:'https://line.me.evil.example/ti/p/abc'}));
 await assertFails(setDoc(doc(admin,...path),{...data,email:'a%0Ab@example.com'}));
 await assertFails(setDoc(doc(admin,...path),{...data,form:'javascript:alert(1)'}));
 await assertFails(setDoc(doc(admin,...path),{...data,studentScore:10}));
 await assertSucceeds(setDoc(doc(admin,...path),{...data,line:'',phone:'+66812345678'}));
 await assertSucceeds(deleteDoc(doc(admin,...path)));
});

test('multi-class work IDs are isolated by course and retain existing scores and permission checks',async()=>{
 const teacher=db('teacher'),admin=db('admin'),ids=['bulk-test-1','bulk-test-2','bulk-test-other','bulk-test-inactive'];
 await env.withSecurityRulesDisabled(async ctx=>{
  const d=ctx.firestore();
  for(const [index,id] of ids.entries()){
   await setDoc(doc(d,'teachingAssignments',id),{teacherUid:index===2?'candidate':'teacher',roomId:'bulk-room-'+index,subjectId:'ENG',termId:'T1',active:index!==3});
   await setDoc(doc(d,'teachingAssignments',id,'roster','S1'),{studentId:'S1',name:'Example only',active:true});
  }
 });
 const work=(d,id)=>doc(d,'teachingAssignments',id,'work','shared-bulk-id');
 const payload={title:'Bulk worksheet',maxScore:10,createdBy:'teacher',createdAt:serverTimestamp(),active:true};
 await assertSucceeds(setDoc(work(teacher,ids[0]),payload));
 await assertSucceeds(setDoc(work(teacher,ids[1]),payload));
 await assertFails(setDoc(work(teacher,ids[2]),payload));
 await assertFails(setDoc(work(teacher,ids[3]),payload));
 const deadline=Timestamp.fromMillis(Date.UTC(2026,11,4,9));
 for(const id of ids.slice(0,2))await assertSucceeds(updateDoc(work(teacher,id),{deadline,revisionDeadline:null,deadlineUpdatedBy:'teacher',deadlineUpdatedAt:serverTimestamp()}));
 const sub=(d,id)=>doc(work(d,id),'submissions','S1');
 await assertSucceeds(setDoc(sub(teacher,ids[0]),{studentId:'S1',submitted:true,score:0,updatedBy:'teacher',updatedAt:serverTimestamp()}));
 await assertFails(setDoc(work(teacher,ids[0]),payload));
 const one=await assertSucceeds(getDoc(sub(admin,ids[0]))),two=await assertSucceeds(getDoc(sub(admin,ids[1])));
 assert.equal(one.data().score,0);assert.equal(two.exists(),false);
 const revised=Timestamp.fromMillis(Date.UTC(2026,11,6,9));
 for(const id of ids.slice(0,2))await assertSucceeds(updateDoc(work(teacher,id),{deadline:revised,revisionDeadline:null,deadlineUpdatedBy:'teacher',deadlineUpdatedAt:serverTimestamp()}));
 assert.equal((await assertSucceeds(getDoc(sub(admin,ids[0])))).data().score,0);
 assert.equal((await assertSucceeds(getDoc(work(admin,ids[1])))).data().deadline.toMillis(),revised.toMillis());
 await assertFails(updateDoc(work(teacher,ids[0]),{maxScore:1}));
 await assertFails(updateDoc(work(teacher,ids[0]),{title:'Renamed'}));

 const other=await assertSucceeds(getDoc(work(admin,ids[2])));assert.equal(other.exists(),false);
});

test('group metadata updates are scoped, audited, nondecreasing and preserve scores',async()=>{
 const teacher=db('teacher'),admin=db('admin'),other=db('candidate'),cid='bulk-test-1',wid='multi_AbCdEf0123456789GhIj';
 const ref=d=>doc(d,'teachingAssignments',cid,'work',wid);
 const payload={title:'Group worksheet',maxScore:10,createdBy:'teacher',createdAt:serverTimestamp(),active:true};
 await assertSucceeds(setDoc(ref(teacher),payload));
 const score=doc(ref(teacher),'submissions','S1');
 await assertSucceeds(setDoc(score,{studentId:'S1',submitted:true,score:10,updatedBy:'teacher',updatedAt:serverTimestamp()}));
 const change={title:'Updated worksheet',maxScore:20,metadataUpdatedBy:'teacher',metadataUpdatedAt:serverTimestamp()};
 await assertFails(updateDoc(ref(other),{...change,metadataUpdatedBy:'candidate'}));
 await assertFails(updateDoc(ref(teacher),{...change,maxScore:9}));
 await assertFails(updateDoc(ref(teacher),{...change,metadataUpdatedBy:'admin'}));
 await assertFails(updateDoc(ref(teacher),{...change,createdBy:'admin'}));
 await assertFails(updateDoc(ref(teacher),{...change,maxScore:1001}));
 await assertFails(updateDoc(ref(teacher),{...change,active:false}));
 await assertSucceeds(updateDoc(ref(teacher),change));
 const snapshot=await assertSucceeds(getDoc(ref(admin)));
 assert.equal(snapshot.data().maxScore,20);assert.equal(snapshot.data().title,'Updated worksheet');
 assert.equal((await assertSucceeds(getDoc(score))).data().score,10);
 await assertFails(updateDoc(ref(teacher),{...change,maxScore:19}));
 await assertFails(updateDoc(doc(teacher,'teachingAssignments',cid,'work','shared-bulk-id'),change));
});

test('class attendance is course/roster scoped, separate from grades, and corrections require audit',async()=>{
 const cid='class-attendance-pilot',session='2026-12-01_3',teacher=db('teacher'),other=db('candidate'),admin=db('admin');
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await setDoc(doc(d,'teachingAssignments',cid),{teacherUid:'teacher',roomId:'R1',subjectId:'ENG',termId:'T1',active:true});await setDoc(doc(d,'teachingAssignments',cid,'roster','S1'),{studentId:'S1',name:'Example only',active:true});});
 const mark=(d,sid='S1',key=session)=>doc(d,'teachingAssignments',cid,'attendanceSessions',key,'marks',sid);
 const data={studentId:'S1',status:'present',updatedBy:'teacher',updatedAt:serverTimestamp()};
 await assertFails(setDoc(mark(other),{...data,updatedBy:'candidate'}));await assertFails(setDoc(mark(teacher,'unknown'),{...data,studentId:'unknown'}));await assertFails(setDoc(mark(teacher,'S1','invalid'),data));await assertFails(setDoc(mark(teacher),{...data,score:5}));await assertSucceeds(setDoc(mark(teacher),data));await assertFails(setDoc(mark(teacher),data));await assertFails(getDoc(mark(other)));await assertSucceeds(getDoc(mark(admin)));await assertFails(updateDoc(mark(teacher),{status:'late',updatedAt:serverTimestamp()}));
 const batch=writeBatch(teacher);batch.set(doc(mark(teacher),'history','edit1'),{before:'present',after:'late',actor:'teacher',at:serverTimestamp()});batch.set(mark(teacher),{...data,status:'late',auditId:'edit1'});await assertSucceeds(batch.commit());await assertFails(deleteDoc(mark(teacher)));await assertSucceeds(setDoc(mark(teacher,'S1','2026-12-01_4'),data));
 await assertSucceeds(updateDoc(doc(admin,'teachingAssignments',cid),{active:false}));await assertFails(setDoc(mark(teacher,'S1','2026-12-01_5'),data));
});

test('qualitative assessment storage is course and roster scoped; null and zero are distinct; updates require matching immutable audit',async()=>{
 const cid='qualitative-pilot',otherCid='qualitative-other',sid='qualitative-student',teacher=db('teacher'),admin=db('admin'),other=db('qualitative-other-teacher'),student=db('qualitative-login'),anon=env.unauthenticatedContext().firestore();
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await setDoc(doc(d,'profiles','qualitative-other-teacher'),{role:'teacher',active:true});await setDoc(doc(d,'students',sid),{code:sid,name:'Synthetic',active:true});for(const [id,uid] of [[cid,'teacher'],[otherCid,'qualitative-other-teacher']]){await setDoc(doc(d,'teachingAssignments',id),{teacherUid:uid,roomId:'R1',subjectId:'ENG',termId:'T1',active:true});await setDoc(doc(d,'teachingAssignments',id,'roster',sid),{studentId:sid,name:'Synthetic',active:true});}});
 const ref=(d,id=sid,course=cid)=>doc(d,'teachingAssignments',course,'qualitativeAssessments',id);
 const values={character:[null,0,null,3,2,null,null,null],reading:[null,2,null,0,3],characterOverall:null,readingOverall:0,planned:20,attended:18};
 const payload={studentId:sid,values,revision:1,updatedBy:'teacher',updatedAt:serverTimestamp()};
 await assertFails(setDoc(ref(other),{...payload,updatedBy:'qualitative-other-teacher'}));
 await assertFails(setDoc(ref(teacher,sid,otherCid),payload));
 await assertFails(setDoc(ref(teacher,'unknown'),{...payload,studentId:'unknown'}));
 for(const invalid of [{...values,character:[0]},{...values,reading:[0,1,2,3,4]},{...values,characterOverall:1.5},{...values,attended:21},{...values,score:100}])await assertFails(setDoc(ref(teacher),{...payload,values:invalid}));
 await assertFails(setDoc(ref(teacher),{...payload,revision:2}));
 await assertSucceeds(setDoc(ref(teacher),payload));
 assert.deepEqual((await assertSucceeds(getDoc(ref(admin)))).data().values,values);
 for(const client of [other,student,anon])await assertFails(getDoc(ref(client)));
 assert.equal((await assertSucceeds(getDoc(ref(other,sid,otherCid)))).exists(),false);
 const next={...values,characterOverall:3},history=doc(ref(teacher),'history','a1'),audit={before:values,after:next,revision:2,actor:'teacher',at:serverTimestamp()};
 const update={...payload,values:next,revision:2,auditId:'a1',updatedAt:serverTimestamp()};
 await assertFails(setDoc(ref(teacher),update));
 await assertFails(setDoc(history,audit));
 let batch=writeBatch(teacher);batch.set(history,{...audit,after:values});batch.set(ref(teacher),update);await assertFails(batch.commit());
 batch=writeBatch(teacher);batch.set(history,audit);batch.set(ref(teacher),update);await assertSucceeds(batch.commit());
 assert.equal((await assertSucceeds(getDoc(ref(teacher)))).data().revision,2);
 await assertFails(updateDoc(history,{after:values}));await assertFails(deleteDoc(history));await assertFails(deleteDoc(ref(teacher)));
 await assertFails(getDoc(doc(ref(other),'history','a1')));
 await assertFails(setDoc(ref(teacher),update));
 await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),'students',sid),{active:false}));
 batch=writeBatch(teacher);batch.set(doc(ref(teacher),'history','a2'),{before:next,after:values,revision:3,actor:'teacher',at:serverTimestamp()});batch.set(ref(teacher),{...payload,revision:3,auditId:'a2'});await assertFails(batch.commit());
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await updateDoc(doc(d,'students',sid),{active:true});await updateDoc(doc(d,'teachingAssignments',cid),{active:false});});
 batch=writeBatch(teacher);batch.set(doc(ref(teacher),'history','a3'),{before:next,after:values,revision:3,actor:'teacher',at:serverTimestamp()});batch.set(ref(teacher),{...payload,revision:3,auditId:'a3'});await assertFails(batch.commit());
});

test('term bonus draft storage is course and roster scoped and requires matching immutable audit',async()=>{
 const cid='bonus-pilot',otherCid='bonus-other',sid='bonus-student',teacher=db('teacher'),admin=db('admin'),other=db('bonus-other-teacher'),student=db('bonus-login'),anon=env.unauthenticatedContext().firestore();
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await setDoc(doc(d,'profiles','bonus-other-teacher'),{role:'teacher',active:true});await setDoc(doc(d,'students',sid),{code:sid,name:'Synthetic',active:true});for(const [id,uid] of [[cid,'teacher'],[otherCid,'bonus-other-teacher']]){await setDoc(doc(d,'teachingAssignments',id),{teacherUid:uid,roomId:'R1',subjectId:'ENG',termId:'T1',active:true});await setDoc(doc(d,'teachingAssignments',id,'roster',sid),{studentId:sid,name:'Synthetic',active:true});}});
 const ref=(d,id=sid,course=cid)=>doc(d,'teachingAssignments',course,'termBonusDrafts',id);
 const values={midCents:null,finalCents:0};
 const payload={studentId:sid,values,revision:1,updatedBy:'teacher',updatedAt:serverTimestamp()};
 await assertFails(setDoc(ref(other),{...payload,updatedBy:'bonus-other-teacher'}));
 await assertFails(setDoc(ref(teacher,sid,otherCid),payload));
 await assertFails(setDoc(ref(teacher,'unknown'),{...payload,studentId:'unknown'}));
 for(const invalid of [{...values,midCents:5001},{...values,finalCents:-1},{...values,midCents:1.5},{midCents:0},{...values,score:100}])await assertFails(setDoc(ref(teacher),{...payload,values:invalid}));
 await assertFails(setDoc(ref(teacher),{...payload,revision:2}));
 await assertSucceeds(setDoc(ref(teacher),payload));
 assert.deepEqual((await assertSucceeds(getDoc(ref(admin)))).data().values,values);
 for(const client of [other,student,anon])await assertFails(getDoc(ref(client)));
 assert.equal((await assertSucceeds(getDoc(ref(other,sid,otherCid)))).exists(),false);
 const next={...values,midCents:125},history=doc(ref(teacher),'history','a1'),audit={before:values,after:next,revision:2,actor:'teacher',at:serverTimestamp()};
 const update={...payload,values:next,revision:2,auditId:'a1',updatedAt:serverTimestamp()};
 await assertFails(setDoc(ref(teacher),update));
 await assertFails(setDoc(history,audit));
 let batch=writeBatch(teacher);batch.set(history,{...audit,after:values});batch.set(ref(teacher),update);await assertFails(batch.commit());
 batch=writeBatch(teacher);batch.set(history,audit);batch.set(ref(teacher),update);await assertSucceeds(batch.commit());
 assert.equal((await assertSucceeds(getDoc(ref(teacher)))).data().revision,2);
 await assertFails(updateDoc(history,{after:values}));await assertFails(deleteDoc(history));await assertFails(deleteDoc(ref(teacher)));
 await assertFails(getDoc(doc(ref(other),'history','a1')));
 await assertFails(setDoc(ref(teacher),update));
 await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),'students',sid),{active:false}));
 batch=writeBatch(teacher);batch.set(doc(ref(teacher),'history','a2'),{before:next,after:values,revision:3,actor:'teacher',at:serverTimestamp()});batch.set(ref(teacher),{...payload,revision:3,auditId:'a2'});await assertFails(batch.commit());
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await updateDoc(doc(d,'students',sid),{active:true});await updateDoc(doc(d,'teachingAssignments',cid),{active:false});});
 batch=writeBatch(teacher);batch.set(doc(ref(teacher),'history','a3'),{before:next,after:values,revision:3,actor:'teacher',at:serverTimestamp()});batch.set(ref(teacher),{...payload,revision:3,auditId:'a3'});await assertFails(batch.commit());
});

test('assessment preset storage is course scoped and requires immutable matching audit',async()=>{
 const cid='preset-pilot',otherCid='preset-other',teacher=db('teacher'),admin=db('admin'),other=db('preset-other-teacher'),anon=env.unauthenticatedContext().firestore();
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await setDoc(doc(d,'profiles','preset-other-teacher'),{role:'teacher',active:true});for(const [id,uid] of [[cid,'teacher'],[otherCid,'preset-other-teacher']])await setDoc(doc(d,'teachingAssignments',id),{teacherUid:uid,roomId:'R1',subjectId:'ENG',termId:'T1',active:true});});
 const ref=(d,course=cid)=>doc(d,'teachingAssignments',course,'assessmentSettings','preset');
 const values={characterMask:26,readingMask:26},payload={courseId:cid,values,revision:1,updatedBy:'teacher',updatedAt:serverTimestamp()};
 await assertFails(setDoc(ref(other),{...payload,updatedBy:'preset-other-teacher'}));
 await assertFails(setDoc(ref(teacher,otherCid),{...payload,courseId:otherCid}));
 for(const invalid of [{characterMask:256,readingMask:26},{characterMask:26,readingMask:32},{characterMask:-1,readingMask:0},{characterMask:26.5,readingMask:0},{...values,studentId:'x'}])await assertFails(setDoc(ref(teacher),{...payload,values:invalid}));
 await assertSucceeds(setDoc(ref(teacher),payload));await assertFails(getDoc(ref(other)));await assertFails(getDoc(ref(anon)));await assertSucceeds(getDoc(ref(admin)));
 const next={characterMask:129,readingMask:16},history=doc(ref(teacher),'history','a1'),audit={before:values,after:next,revision:2,actor:'teacher',at:serverTimestamp()},update={...payload,values:next,revision:2,auditId:'a1',updatedAt:serverTimestamp()};
 await assertFails(setDoc(ref(teacher),update));await assertFails(setDoc(history,audit));
 const bad=writeBatch(teacher);bad.set(history,{...audit,after:values});bad.set(ref(teacher),update);await assertFails(bad.commit());
 const batch=writeBatch(teacher);batch.set(history,audit);batch.set(ref(teacher),update);await assertSucceeds(batch.commit());
 await assertFails(deleteDoc(history));await assertFails(deleteDoc(ref(teacher)));await assertFails(getDoc(doc(ref(other),'history','a1')));
 await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),'teachingAssignments',cid),{active:false}));
 const closed=writeBatch(teacher);closed.set(doc(ref(teacher),'history','a2'),{before:next,after:values,revision:3,actor:'teacher',at:serverTimestamp()});closed.set(ref(teacher),{...payload,revision:3,auditId:'a2'});await assertFails(closed.commit());
});

test('grading profile storage is course scoped and requires immutable matching audit',async()=>{
 const cid='grading-pilot',otherCid='grading-other',teacher=db('teacher'),admin=db('admin'),other=db('grading-other-teacher'),anon=env.unauthenticatedContext().firestore();
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await setDoc(doc(d,'profiles','grading-other-teacher'),{role:'teacher',active:true});for(const [id,uid] of [[cid,'teacher'],[otherCid,'grading-other-teacher']])await setDoc(doc(d,'teachingAssignments',id),{teacherUid:uid,roomId:'R1',subjectId:'ENG',termId:'T1',active:true});});
 const ref=(d,course=cid)=>doc(d,'teachingAssignments',course,'gradingSettings','profile');
 const values={template:'30-20-30-20',criteria:[8000,7500,7000,6500,6000,5500,5000],mode:'custom',decimals:0,thresholdCents:75,bonusEnabled:true},payload={courseId:cid,values,revision:1,updatedBy:'teacher',updatedAt:serverTimestamp()};
 await assertFails(setDoc(ref(other),{...payload,updatedBy:'grading-other-teacher'}));
 await assertFails(setDoc(ref(teacher,otherCid),{...payload,courseId:otherCid}));
 for(const invalid of [{...values,criteria:[8000,8000,7000,6500,6000,5500,5000]},{...values,criteria:[10001,7500,7000,6500,6000,5500,5000]},{...values,thresholdCents:0},{...values,mode:'bad'},{...values,decimals:3},{...values,bonusEnabled:'true'},{...values,studentId:'x'}])await assertFails(setDoc(ref(teacher),{...payload,values:invalid}));
 await assertSucceeds(setDoc(ref(teacher),payload));await assertFails(getDoc(ref(other)));await assertFails(getDoc(ref(anon)));await assertSucceeds(getDoc(ref(admin)));
 const next={...values,bonusEnabled:false},history=doc(ref(teacher),'history','a1'),audit={before:values,after:next,revision:2,actor:'teacher',at:serverTimestamp()},update={...payload,values:next,revision:2,auditId:'a1',updatedAt:serverTimestamp()};
 await assertFails(setDoc(ref(teacher),update));await assertFails(setDoc(history,audit));
 const bad=writeBatch(teacher);bad.set(history,{...audit,after:values});bad.set(ref(teacher),update);await assertFails(bad.commit());
 const batch=writeBatch(teacher);batch.set(history,audit);batch.set(ref(teacher),update);await assertSucceeds(batch.commit());
 await assertFails(deleteDoc(history));await assertFails(deleteDoc(ref(teacher)));await assertFails(getDoc(doc(ref(other),'history','a1')));
 await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),'teachingAssignments',cid),{active:false}));
 const closed=writeBatch(teacher);closed.set(doc(ref(teacher),'history','a2'),{before:next,after:values,revision:3,actor:'teacher',at:serverTimestamp()});closed.set(ref(teacher),{...payload,revision:3,auditId:'a2'});await assertFails(closed.commit());
});

test('assignment category memory is course scoped, active-work only and audited',async()=>{
 const cid='memory-pilot',otherCid='memory-other',wid='work-demo',teacher=db('teacher'),admin=db('admin'),other=db('memory-other-teacher'),anon=env.unauthenticatedContext().firestore();
 await env.withSecurityRulesDisabled(async c=>{const d=c.firestore();await setDoc(doc(d,'profiles','memory-other-teacher'),{role:'teacher',active:true});for(const [id,uid] of [[cid,'teacher'],[otherCid,'memory-other-teacher']]){await setDoc(doc(d,'teachingAssignments',id),{teacherUid:uid,roomId:'R1',subjectId:'ENG',termId:'T1',active:true});await setDoc(doc(d,'teachingAssignments',id,'work',wid),{active:true,title:'Synthetic',maxScore:10});}});
 const ref=(d,course=cid,work=wid)=>doc(d,'teachingAssignments',course,'assignmentCategories',work);
 const values={category:0},payload={workId:wid,values,revision:1,updatedBy:'teacher',updatedAt:serverTimestamp()};
 await assertFails(setDoc(ref(other),{...payload,updatedBy:'memory-other-teacher'}));
 await assertFails(setDoc(ref(teacher,otherCid),payload));
 await assertFails(setDoc(ref(teacher,cid,'unknown'),{...payload,workId:'unknown'}));
 for(const invalid of [{category:4},{category:-1},{category:1.5},{category:'0'},{category:0,score:10},{}])await assertFails(setDoc(ref(teacher),{...payload,values:invalid}));
 await assertSucceeds(setDoc(ref(teacher),payload));await assertFails(getDoc(ref(other)));await assertFails(getDoc(ref(anon)));await assertSucceeds(getDoc(ref(admin)));
 const next={category:null},history=doc(ref(teacher),'history','a1'),audit={before:values,after:next,revision:2,actor:'teacher',at:serverTimestamp()},update={...payload,values:next,revision:2,auditId:'a1',updatedAt:serverTimestamp()};
 await assertFails(setDoc(ref(teacher),update));await assertFails(setDoc(history,audit));
 const wrong=writeBatch(teacher);wrong.set(history,{...audit,after:values});wrong.set(ref(teacher),update);await assertFails(wrong.commit());
 const batch=writeBatch(teacher);batch.set(history,audit);batch.set(ref(teacher),update);await assertSucceeds(batch.commit());
 await assertFails(deleteDoc(history));await assertFails(deleteDoc(ref(teacher)));
 await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),'teachingAssignments',cid,'work',wid),{active:false}));
 const closed=writeBatch(teacher);closed.set(doc(ref(teacher),'history','a2'),{before:next,after:values,revision:3,actor:'teacher',at:serverTimestamp()});closed.set(ref(teacher),{...payload,revision:3,auditId:'a2'});await assertFails(closed.commit());
});

test('academic adapters end-to-end persist, audit, reject stale edits and produce valid backup and SGS review',async()=>{
 const cid='integration-academic',sid='90123',wid='integration-work',base='teachingAssignments/'+cid;
 const teacher=db('teacher'),admin=db('owner'),outsider=db('candidate'),actor='teacher';
 const parents=[
  {path:'students/'+sid,data:{code:sid,name:'Synthetic Integration',active:true}},
  {path:base,data:{teacherUid:actor,roomId:'R1',subjectId:'ENG',termId:'T1',active:true}},
  {path:base+'/roster/'+sid,data:{studentId:sid,name:'Synthetic Integration',active:true}},
  {path:base+'/work/'+wid,data:{title:'Synthetic Work',maxScore:10,active:true}},
  {path:base+'/work/'+wid+'/submissions/'+sid,data:{studentId:sid,score:7,submitted:true,updatedBy:actor,updatedAt:Timestamp.fromMillis(1000)}}
 ];
 await env.withSecurityRulesDisabled(async c=>{for(const r of parents)await setDoc(doc(c.firestore(),r.path),r.data)});
 const paths=[base+'/qualitativeAssessments/'+sid,base+'/termBonusDrafts/'+sid,base+'/assessmentSettings/preset',base+'/gradingSettings/profile',base+'/assignmentCategories/'+wid];
 const a=blankAssessment();a.character[1]='0';a.character[3]='2';a.reading[4]='3';
 const selection={character:[2,4,5],reading:[2,4,5]};
 const profile={...defaultGradingProfile(),policy:{mode:'custom',decimals:0,threshold:.75},bonusEnabled:true};
 assert.equal((await loadAssessment(teacher,cid,sid)).revision,0);
 assert.equal((await loadBonus(teacher,cid,sid)).revision,0);
 assert.equal((await loadPreset(teacher,cid)).revision,0);
 assert.equal((await loadGradingProfile(teacher,cid)).revision,0);
 assert.equal((await loadWorkCategory(teacher,cid,wid)).revision,0);
 const operations=[
  [()=>saveAssessment(teacher,cid,sid,actor,0,a),()=>saveAssessment(teacher,cid,sid,actor,1,{...a,characterOverall:'3'})],
  [()=>saveBonus(teacher,cid,sid,actor,0,{mid:'0',final:''}),()=>saveBonus(teacher,cid,sid,actor,1,{mid:'1.25',final:'0'})],
  [()=>savePreset(teacher,cid,actor,0,selection),()=>savePreset(teacher,cid,actor,1,{character:[2,4],reading:[2,4,5]})],
  [()=>saveGradingProfile(teacher,cid,actor,0,profile),()=>saveGradingProfile(teacher,cid,actor,1,{...profile,policy:{...profile.policy,threshold:.8}})],
  [()=>saveWorkCategory(teacher,cid,wid,actor,0,0),()=>saveWorkCategory(teacher,cid,wid,actor,1,1)]
 ];
 for(const [create,edit] of operations){assert.deepEqual(await create(),{revision:1,changed:true});assert.deepEqual(await edit(),{revision:2,changed:true});await assert.rejects(create);}
 const saved=await loadAssessment(teacher,cid,sid);
 assert.equal(saved.revision,2);assert.equal(saved.draft.character[1],'0');assert.equal(saved.draft.character[4],'');assert.equal(saved.draft.characterOverall,'3');
 assert.deepEqual(await loadBonus(teacher,cid,sid),{revision:2,draft:{mid:'1.25',final:'0'}});
 assert.deepEqual(await loadPreset(teacher,cid),{revision:2,selection:{character:[2,4],reading:[2,4,5]}});
 assert.equal((await loadGradingProfile(teacher,cid)).profile.policy.threshold,.8);
 assert.deepEqual(await loadWorkCategory(teacher,cid,wid),{revision:2,category:1});
 assert.deepEqual(await saveAssessment(teacher,cid,sid,actor,2,saved.draft),{revision:2,changed:false});
 for(const path of paths)await assertFails(getDoc(doc(outsider,path)));
 await assertFails(saveBonus(outsider,cid,sid,'candidate',2,{mid:'9',final:'0'}));
 const packet=savedAssessmentSgsPlan({scope:{course:cid,term:'T1',room:'R1',subject:'ENG'},roster:[sid],ids:[sid],selection,saved:{[sid]:saved},createdAt:'2026-12-01T03:00:00Z'});
 assert.deepEqual(packet.cells.map(c=>[c.field,c.level]),[['character2',0],['character4',2],['reading5',3]]);
 assert.equal(packet.blank,3);
 const encode=v=>v instanceof Timestamp?{$type:'timestamp',seconds:v.seconds,nanoseconds:v.nanoseconds}:Array.isArray(v)?v.map(encode):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)])):v;
 const rows=[];
 for(const path of ['profiles/teacher','rooms/R1','subjects/ENG','terms/T1',...parents.map(r=>r.path),...paths]){
  const snap=await getDoc(doc(admin,path));assert.ok(snap.exists(),path);rows.push({path,data:encode(snap.data())});
 }
 for(const path of paths){const histories=await getDocs(collection(admin,path+'/history'));assert.equal(histories.size,1);for(const h of histories.docs)rows.push({path:h.ref.path,data:encode(h.data())});}
 assert.deepEqual(inspectBackup({format:'gradeflow-firestore-v1',project:'gradeflow-next',rows}).issues,[]);
 assert.equal(compareBackup(rows,structuredClone(rows)).equal,rows.length);
 assert.equal((await getDoc(doc(admin,base+'/work/'+wid+'/submissions/'+sid))).data().score,7);
});

test('missing-only academic recovery adapter creates only absent drafts and protects existing data',async()=>{
 const cid='recovery-adapter-demo',sid='90124',wid='recovery-work',base='teachingAssignments/'+cid,owner=db('owner'),teacher=db('teacher'),other=db('candidate');
 const parents=[
  {path:'profiles/teacher',data:{role:'teacher',active:true,name:'Teacher Name'}},
  {path:'rooms/R1',data:{active:true}},{path:'subjects/ENG',data:{active:true}},{path:'terms/T1',data:{active:true}},
  {path:base,data:{teacherUid:'teacher',roomId:'R1',subjectId:'ENG',termId:'T1',active:true}},
  {path:'students/'+sid,data:{code:sid,name:'Recovery Synthetic',active:true}},
  {path:base+'/roster/'+sid,data:{studentId:sid,name:'Recovery Synthetic',active:true}},
  {path:base+'/work/'+wid,data:{title:'Synthetic Work',maxScore:10,active:true}}
 ];
 // Shared master documents already exist; only seed the unique fixture.
 await env.withSecurityRulesDisabled(async c=>{for(const r of parents.slice(4))await setDoc(doc(c.firestore(),r.path),r.data)});
 const stamp={$type:'timestamp',seconds:1796094000,nanoseconds:0};
 const sourceRow=(path,identity,values)=>({path:base+'/'+path,data:{...identity,values,revision:1,updatedBy:'teacher',updatedAt:stamp}});
 const bonus=sourceRow('termBonusDrafts/'+sid,{studentId:sid},{midCents:0,finalCents:null});
 const preset=sourceRow('assessmentSettings/preset',{courseId:cid},{characterMask:26,readingMask:26});
 const category=sourceRow('assignmentCategories/'+wid,{workId:wid},{category:0});
 const grading=sourceRow('gradingSettings/profile',{courseId:cid},{template:'30-20-30-20',criteria:[8000,7500,7000,6500,6000,5500,5000],mode:'nearest',decimals:2,thresholdCents:50,bonusEnabled:false});
 const source=[...parents,bonus,preset,category,grading];
 const plan=planAcademicRecovery(source,parents);assert.equal(plan.eligible.length,4);
 const item=path=>plan.eligible.find(r=>r.path===path);
 const run=row=>restoreMissingAcademicDraft(owner,row,'owner',()=> 'owner');
 await assertFails(restoreMissingAcademicDraft(other,item(bonus.path),'candidate',()=> 'candidate'));
 await assert.rejects(()=>restoreMissingAcademicDraft(owner,item(bonus.path),'owner',()=> 'other'));
 assert.equal(await run(item(bonus.path)),'created');
 assert.deepEqual(await loadBonus(teacher,cid,sid),{revision:1,draft:{mid:'0',final:''}});
 await saveBonus(teacher,cid,sid,'teacher',1,{mid:'2.25',final:'0'});
 assert.equal(await run(item(bonus.path)),'history');
 assert.deepEqual(await loadBonus(teacher,cid,sid),{revision:2,draft:{mid:'2.25',final:'0'}});
 await savePreset(teacher,cid,'teacher',0,{character:[1],reading:[1]});
 assert.equal(await run(item(preset.path)),'exists');
 assert.deepEqual((await loadPreset(teacher,cid)).selection,{character:[1],reading:[1]});
 await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),base+'/work/'+wid),{title:'Changed Work'}));
 await assert.rejects(()=>run(item(category.path)),/ข้อมูลอ้างอิงเปลี่ยน/);
 assert.equal((await getDoc(doc(owner,category.path))).exists(),false);
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),grading.path+'/history/orphan'),{synthetic:true}));
 assert.equal(await run(item(grading.path)),'history');
 assert.equal((await getDoc(doc(owner,grading.path))).exists(),false);
 await assert.rejects(()=>run({...item(category.path),identity:'wrong'}));
});


// Owner acceptance: isolated synthetic fixtures; no production or staging database.
// The first two tests intentionally assert the conservative policy under review.
// Failures are evidence of a gap, not a reason to weaken assertions.
async function phase8AttendanceFixture(tag, studentActive=true){
 const cid='phase8-att-'+tag, sid='phase8-s-'+tag, uid='phase8-t-'+tag;
 const adminUid='phase8-admin-'+tag, ownerUid='phase8-owner-'+tag, otherUid='phase8-other-'+tag, inactiveUid='phase8-inactive-'+tag;
 await env.withSecurityRulesDisabled(async c=>{
  const d=c.firestore();
  for(const [id,role,active] of [[uid,'teacher',true],[adminUid,'admin',true],[ownerUid,'super_admin',true],[otherUid,'teacher',true],[inactiveUid,'teacher',false]])await setDoc(doc(d,'profiles',id),{role,active});
  await setDoc(doc(d,'students',sid),{code:sid,name:'Synthetic acceptance',active:studentActive});
  await setDoc(doc(d,'teachingAssignments',cid),{teacherUid:uid,roomId:'phase8-room',subjectId:'phase8-subject',termId:'phase8-term',active:true});
  await setDoc(doc(d,'teachingAssignments',cid,'roster',sid),{studentId:sid,name:'Synthetic acceptance',active:true});
 });
 const path=(key='2026-12-01_1')=>['teachingAssignments',cid,'attendanceSessions',key,'marks'];
 return {cid,sid,uid,adminUid,ownerUid,otherUid,inactiveUid,path,mark:(d,key)=>doc(d,...path(key),sid),data:()=>({studentId:sid,status:'present',updatedBy:uid,updatedAt:serverTimestamp()})};
}

test('phase8 owner gate: inactive student with stale active roster cannot receive new attendance',async()=>{
 const f=await phase8AttendanceFixture('inactive',false);
 const teacher=db(f.uid);
 await assertFails(setDoc(f.mark(teacher),f.data()));
 await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),'students',f.sid),{active:true}));
 await assertSucceeds(setDoc(f.mark(teacher),f.data()));
 await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),'students',f.sid),{active:false}));
 const mark=f.mark(teacher), history=doc(mark,'history','inactive-correction');
 const batch=writeBatch(teacher);
 batch.set(history,{before:'present',after:'late',actor:f.uid,at:serverTimestamp()});
 batch.set(mark,{...f.data(),status:'late',auditId:'inactive-correction'});
 await assertFails(batch.commit());
 assert.equal((await assertSucceeds(getDoc(mark))).data().status,'present');
 assert.equal((await assertSucceeds(getDoc(history))).exists(),false);
});

test('phase8 owner gate: nonexistent calendar date is rejected; valid date is accepted',async()=>{
 const f=await phase8AttendanceFixture('calendar'),teacher=db(f.uid);
 for(const key of ['2026-02-28_1','2024-02-29_1','2000-02-29_1','2026-04-30_1','2026-12-31_12','2026-08-09_1'])await assertSucceeds(setDoc(f.mark(teacher,key),f.data()));
 for(const key of ['2026-02-31_1','2026-02-29_1','1900-02-29_1','2026-04-31_1','0000-01-01_1','2026-01-00_1','2026-01-01_13','invalid'])await assertFails(setDoc(f.mark(teacher,key),f.data()));
});

test('phase8 owner gate: attendance GET and LIST are scoped; closed course is read-only for staff',async()=>{
 const f=await phase8AttendanceFixture('roles'),teacher=db(f.uid);
 await assertSucceeds(setDoc(f.mark(teacher),f.data()));
 const permitted=[teacher,db(f.adminUid),db(f.ownerUid)];
 const denied=[db(f.otherUid),db(f.inactiveUid),db('phase8-student-login'),env.unauthenticatedContext().firestore()];
 for(const client of permitted){await assertSucceeds(getDoc(f.mark(client)));await assertSucceeds(getDocs(collection(client,...f.path())));}
 for(const client of denied){await assertFails(getDoc(f.mark(client)));await assertFails(getDocs(collection(client,...f.path())));}
 await env.withSecurityRulesDisabled(c=>updateDoc(doc(c.firestore(),'teachingAssignments',f.cid),{active:false}));
 // Characterize historical read behavior; owner must confirm retention policy.
 for(const client of permitted){await assertSucceeds(getDoc(f.mark(client)));await assertSucceeds(getDocs(collection(client,...f.path())));}
 for(const client of denied){await assertFails(getDoc(f.mark(client)));await assertFails(getDocs(collection(client,...f.path())));}
 await assertFails(setDoc(f.mark(teacher,'2026-12-01_2'),f.data()));
});

test('phase8 owner gate: single-room metadata edit does not change another room or either score',async()=>{
 const uid='phase8-group-teacher',ids=['phase8-group-a','phase8-group-b'],wid='multi_AbCdEf0123456789GhIj',sid='phase8-group-student';
 await env.withSecurityRulesDisabled(async c=>{
  const d=c.firestore();
  await setDoc(doc(d,'profiles',uid),{role:'teacher',active:true});
  await setDoc(doc(d,'students',sid),{code:sid,name:'Synthetic',active:true});
  for(const cid of ids){
   await setDoc(doc(d,'teachingAssignments',cid),{teacherUid:uid,roomId:cid,subjectId:'phase8-subject',termId:'phase8-term',active:true});
   await setDoc(doc(d,'teachingAssignments',cid,'roster',sid),{studentId:sid,name:'Synthetic',active:true});
   await setDoc(doc(d,'teachingAssignments',cid,'work',wid),{title:'Synthetic group',maxScore:10,createdBy:uid,createdAt:Timestamp.fromMillis(1000),active:true});
   await setDoc(doc(d,'teachingAssignments',cid,'work',wid,'submissions',sid),{studentId:sid,score:5,submitted:true,updatedBy:uid,updatedAt:Timestamp.fromMillis(1000)});
  }
 });
 const d=db(uid),work=cid=>doc(d,'teachingAssignments',cid,'work',wid);
 await assertSucceeds(updateDoc(work(ids[0]),{title:'Edited only A',maxScore:20,metadataUpdatedBy:uid,metadataUpdatedAt:serverTimestamp()}));
 assert.equal((await assertSucceeds(getDoc(work(ids[0])))).data().maxScore,20);
 const b=(await assertSucceeds(getDoc(work(ids[1])))).data();
 assert.equal(b.title,'Synthetic group');assert.equal(b.maxScore,10);
 for(const cid of ids)assert.equal((await assertSucceeds(getDoc(doc(work(cid),'submissions',sid)))).data().score,5);
 // Divergent metadata is possible by design of current rules; owner decides whether UI must enforce group atomicity.
});
