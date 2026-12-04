import {after,test} from 'node:test';
import assert from 'node:assert/strict';
import {deleteApp,initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {schoolGoogleEnabled,schoolStudentNumber,verifiedSchoolNumber,readSchoolGoogleResults} from '../lib/student-school-google.ts';
assert.match(process.env.FIRESTORE_EMULATOR_HOST??'',/^(127\.0\.0\.1|localhost):\d+$/);
const app=initializeApp({projectId:'demo-gradeflow'},'school-google');const db=getFirestore(app);after(()=>deleteApp(app));
test('school email and actual verified Google identity required',()=>{
 const t={uid:'uid-a',email:'00001@spw.ac.th',email_verified:true,firebase:{sign_in_provider:'google.com',identities:{'google.com':['google-a']}}};
 const u={uid:'uid-a',email:'00001@spw.ac.th',emailVerified:true,disabled:false,providerData:[{providerId:'google.com',uid:'google-a',email:'00001@spw.ac.th'}]};
 assert.equal(verifiedSchoolNumber(t,u),'00001');
 assert.equal(schoolStudentNumber('68012345@spw.ac.th'),null);
 assert.equal(schoolStudentNumber('00001@spw.ac.th'),'00001');
 assert.equal(schoolStudentNumber('6800001@spw.ac.th'),null);
 assert.equal(schoolStudentNumber('123456789@spw.ac.th'),null);
 assert.equal(verifiedSchoolNumber(t,{...u,email:'69000001@spw.ac.th'}),null);
 assert.equal(verifiedSchoolNumber(t,{...u,providerData:[{...u.providerData[0],email:'69000001@spw.ac.th'}]}),null);
 assert.equal(schoolStudentNumber('123@spw.ac.th.attacker.com'),null);assert.equal(schoolStudentNumber('teacher@spw.ac.th'),null);
 assert.equal(verifiedSchoolNumber({...t,email_verified:false},u),null);
 assert.equal(verifiedSchoolNumber({...t,firebase:{...t.firebase,sign_in_provider:'password'}},u),null);
 assert.equal(verifiedSchoolNumber(t,{...u,disabled:true}),null);
 assert.equal(verifiedSchoolNumber(t,{...u,email:'00002@spw.ac.th'}),null);
 assert.equal(verifiedSchoolNumber(t,{...u,providerData:[{...u.providerData[0],uid:'other'}]}),null);
 const env={VERCEL:'1',VERCEL_ENV:'production',STUDENT_PORTAL_PROJECT_ID:'gradeflow-next',STUDENT_STAFF_LOOKUP_PRODUCTION_ENABLED:'true',STUDENT_VIEWING_WINDOW_PRODUCTION_ENABLED:'true'};
 assert.equal(schoolGoogleEnabled(env),false);assert.equal(schoolGoogleEnabled({...env,STUDENT_SCHOOL_GOOGLE_PRODUCTION_ENABLED:'true'}),true);
});
test('verified students see only their own published courses, missing work and exam scores in the window',async()=>{
 const now=Date.now(),opens=now+1000,closes=now+60_000,at=()=>opens+100;
 const term='google-term',aTerm='studentPortalViews/pub-a/terms/'+term,bTerm='studentPortalViews/pub-b/terms/'+term;
 const exam={title:'สอบกลางภาค',course:'english-course',subjectName:'English',maxScore:20,submitted:true,deadline:null,revisionDeadline:null};
 const batch=db.batch();
 for(const [path,data] of Object.entries({
  'portalConfig/student':{enabled:true},
  'portalConfig/studentScoreWindow':{opensAt:opens,closesAt:closes},
  'students/google-a':{code:'00001',active:true},
  'students/google-b':{code:'00002',active:true},
  'students/google-disabled':{code:'00003',active:false},
  'studentPortalOwners/google-a':{uid:'pub-a',studentId:'google-a'},
  'studentPortalOwners/google-b':{uid:'pub-b',studentId:'google-b'},
  'studentPortalBindings/pub-a':{uid:'pub-a',studentId:'google-a',active:true},
  'studentPortalBindings/pub-b':{uid:'pub-b',studentId:'google-b',active:true},
  [aTerm]:{label:'Synthetic term'},[bTerm]:{label:'Synthetic term'},
  [aTerm+'/works/exam']:{...exam,score:0},
  [aTerm+'/works/missing']:{...exam,title:'งานยังไม่ส่ง',submitted:false,score:null},
  [bTerm+'/works/exam']:{...exam,score:19},
  'studentPortalViews/pub-b/terms/b-only':{label:'Another published term'},
  'studentPortalViews/pub-a/terms/withdrawn/works/orphan':{...exam,score:17},
  'teachingAssignments/unpublished-course/work/raw-exam/submissions/google-a':{studentId:'google-a',submitted:true,score:18},
 }))batch.set(db.doc(path),data);
 await batch.commit();
 assert.equal(await readSchoolGoogleResults(db,'00001',term,false,()=>now),null);
 const a=await readSchoolGoogleResults(db,'00001',undefined,false,at);
 const b=await readSchoolGoogleResults(db,'00002',term,false,at);
 assert.deepEqual(a.terms.map(row=>row.id),[term]);
 assert.equal(a.selectedTerm,term);
 assert.deepEqual(a.initialResult.works.map(w=>[w.title,w.subject,w.score,w.submitted]),[['สอบกลางภาค','English',0,true],['งานยังไม่ส่ง','English',null,false]]);
 assert.equal(b.works.find(w=>w.id==='exam').score,19);
 assert.doesNotMatch(JSON.stringify(a),/google-b|pub-b|unpublished-course|raw-exam|orphan/);
 assert.equal(await readSchoolGoogleResults(db,'00001','b-only',false,at),null);
 assert.equal(await readSchoolGoogleResults(db,'00001','withdrawn',false,at),null);
 assert.deepEqual(await readSchoolGoogleResults(db,'00001',term,true,at),{expiresAt:closes});
 assert.equal(await readSchoolGoogleResults(db,'00003',term,false,at),null);
 assert.equal(await readSchoolGoogleResults(db,'00001',term,false,()=>closes),null);
 await db.doc('portalConfig/student').update({enabled:false});
 assert.equal(await readSchoolGoogleResults(db,'00001',term,false,at),null);
 await db.doc('portalConfig/student').update({enabled:true});
 await db.doc('studentPortalBindings/pub-a').update({active:false});
 assert.equal(await readSchoolGoogleResults(db,'00001',term,false,at),null);
 await db.doc('studentPortalBindings/pub-a').update({active:true});
 const duplicate=db.doc('students/google-duplicate');
 await duplicate.set({code:'00001',active:true});
 assert.equal(await readSchoolGoogleResults(db,'00001',term,false,at),null);
 await duplicate.delete();
 await db.doc(aTerm).delete();
 assert.equal(await readSchoolGoogleResults(db,'00001',term,true,at),null);
});
