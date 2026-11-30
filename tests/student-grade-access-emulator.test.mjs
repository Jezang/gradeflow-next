import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac, randomUUID} from 'node:crypto';
import {deleteApp, initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {manageGradeCode, readGradesWithCode} from '../lib/student-grade-access.ts';

assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost):\d+$/);
const key = Buffer.alloc(32, 7);
const projectId = 'demo-gradeflow';
const app = initializeApp({projectId}, 'grade-access');
const db = getFirestore(app);
after(() => deleteApp(app));

test('shared score page isolates, expires, rotates and revokes student codes without Auth accounts', async () => {
  const sid = 'synthetic-' + randomUUID();
  const peer = 'peer-' + randomUUID();
  const config = db.doc('portalConfig/student');
  await config.set({enabled:true});
  await Promise.all([sid, peer].map(id => db.doc('students/' + id).set({active:true})));

  const first = await manageGradeCode(db, sid, true, key);
  assert.match(first.code, /^[0-9]{20}$/);
  const other = await manageGradeCode(db, peer, true, key);
  const owner = await db.doc('studentPortalOwners/' + sid).get();
  const binding = await db.doc('studentPortalBindings/' + owner.get('uid')).get();
  assert.equal(binding.get('credentialVersion'), undefined);

  const term = db.doc('studentPortalViews/' + owner.get('uid') + '/terms/term-one');
  await term.set({label:'Synthetic term'});
  const work = {course:'Science', title:'Synthetic work', score:0, maxScore:10, submitted:true, deadline:null, revisionDeadline:null};
  await term.collection('works').doc('graded').set(work);
  await term.collection('works').doc('ungraded').set({...work, score:null});
  assert.deepEqual(await readGradesWithCode(db, first.code, key), {terms:[{id:'term-one', label:'Synthetic term'}]});
  await term.collection('works').doc('missing').set({...work, score:null, submitted:false});
  assert.deepEqual(await readGradesWithCode(db, first.code, key, 'term-one'), {
    summary:{points:0, possible:10, champions:1}, standings:null,
    works:[
      {id:'graded', subject:'Science', title:'Synthetic work', score:0, maxScore:10, submitted:true, attendance:undefined},
      {id:'missing', subject:'Science', title:'Synthetic work', score:null, maxScore:10, submitted:false, attendance:undefined},
      {id:'ungraded', subject:'Science', title:'Synthetic work', score:null, maxScore:10, submitted:true, attendance:undefined},
    ],
  });
  assert.equal(await readGradesWithCode(db, other.code, key, 'term-one'), null);
  assert.equal(await readGradesWithCode(db, sid, key), null);

  const second = await manageGradeCode(db, sid, true, key);
  assert.equal(await readGradesWithCode(db, first.code, key), null);
  const hash = createHmac('sha256', key).update(second.code).digest('hex');
  await db.doc('studentGradeAccessCodes/' + hash).update({expiresAt:Date.now() - 1});
  assert.equal(await readGradesWithCode(db, second.code, key), null);

  const third = await manageGradeCode(db, sid, true, key);
  await config.set({enabled:false});
  assert.equal(await readGradesWithCode(db, third.code, key), null);
  await config.set({enabled:true});
  await term.delete();
  assert.equal(await readGradesWithCode(db, third.code, key, 'term-one'), null);
  await manageGradeCode(db, sid, false, key);
  assert.equal(await readGradesWithCode(db, third.code, key), null);
});

test('scheduled score codes are accepted only during their access window', async () => {
  const sid = 'scheduled-' + randomUUID();
  await db.doc('students/' + sid).set({active:true});
  await db.doc('portalConfig/student').set({enabled:true});
  const now = Date.now();
  const afterOpening = now + 60_000;
  const expiresAt = now + 120_000;
  const grant = await manageGradeCode(db, sid, true, key, {opensAt:afterOpening, closesAt:expiresAt});
  const hash = createHmac('sha256', key).update(grant.code).digest('hex');
  const record = db.doc('studentGradeAccessCodes/' + hash);
  assert.equal(await readGradesWithCode(db, grant.code, key), null);
  await record.update({opensAt: now - 60_000});
  assert.deepEqual(await readGradesWithCode(db, grant.code, key), {expiresAt, terms:[]});
  await record.update({expiresAt: now - 1});
  assert.equal(await readGradesWithCode(db, grant.code, key), null);
  await assert.rejects(manageGradeCode(db, sid, true, key, {opensAt:expiresAt, closesAt:afterOpening}), /Invalid access window/);
});

test('guesses are rate limited and leading zero codes are accepted as strings', async () => {
  const code = '00000000000000000123';
  const hash = createHmac('sha256', key).update(code).digest('hex');
  const shard = Number.parseInt(hash.slice(0,2), 16) % 32;
  const limits = db.doc('studentGradeAccessLimits/' + shard);
  const bucket = Math.floor(Date.now() / 300000);
  await limits.set({bucket, attempts:119});
  assert.equal(await readGradesWithCode(db, code, key), null);
  assert.equal(await readGradesWithCode(db, code, key), 'limited');
  await limits.delete();
});

test('published room and overall rankings use submission rate, ties and no peer details', async () => {
  const own = 'rank-target';
  const termId = 'rank-term';
  await db.doc('portalConfig/student').set({enabled:true});
  const fixtures = Array.from({length:11}, (_,index) => ({
    id:index === 0 ? own : 'rank-peer-' + index,
    course:index === 10 ? 'b' : 'a',
    submitted:index < 3 || index === 10,
  }));
  const batch = db.batch();
  batch.set(db.doc('teachingAssignments/a'), {termId, roomId:'room-a'});
  batch.set(db.doc('teachingAssignments/b'), {termId, roomId:'room-b'});
  for (const {id, course, submitted} of fixtures) {
    batch.set(db.doc('students/' + id), {active:true, name:'Private peer name'});
    batch.set(db.doc('studentPortalOwners/' + id), {studentId:id, uid:id});
    batch.set(db.doc('studentPortalBindings/' + id), {studentId:id, uid:id, active:true});
    const term = db.doc(`studentPortalViews/${id}/terms/${termId}`);
    batch.set(term, {label:'Ranking fixture'});
    const work = {course, title:'One', maxScore:10, deadline:null, revisionDeadline:null};
    batch.set(term.collection('works').doc('1_' + course + '_one'), {...work, submitted:true, score:id === own ? 0 : 10});
    batch.set(term.collection('works').doc('1_' + course + '_two'), {...work, title:'Two', submitted, score:submitted ? 0 : null});
    if (id !== own && submitted) {
      batch.set(term.collection('works').doc('1_' + course + '_three'), {...work, title:'Three', submitted:false, score:null});
    }
  }
  await batch.commit();
  const issued = await manageGradeCode(db, own, true, key);
  const result = await readGradesWithCode(db, issued.code, key, termId, true);
  assert.deepEqual(result.standings, {room:1, overall:1});
  assert.deepEqual(result.summary, {points:0, possible:20, champions:3});
  assert.equal(result.works.length, 2);
  assert.doesNotMatch(JSON.stringify(result), /Private peer name|rank-peer/);
  await db.doc('studentPortalViews/rank-peer-1/terms/' + termId).delete();
  const reduced = await readGradesWithCode(db, issued.code, key, termId, true);
  assert.deepEqual(reduced.standings, {room:null, overall:1});
});

test('student number preview shows invented grades only and always fails closed outside staging preview', async () => {
  const {POST} = await import('../app/api/student/grades/route.ts');
  const env = {VERCEL:'1', VERCEL_ENV:'preview', STUDENT_PORTAL_SERVER_ENABLED:'true', STUDENT_PORTAL_PROJECT_ID:'radeflow-next-staging'};
  const saved = Object.fromEntries(Object.keys(env).map(k => [k,process.env[k]]));
  const call = body => POST(new Request('http://localhost/api/student/grades', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}));
  try {
    Object.assign(process.env, env);
    assert.equal((await call({studentNumber:'00001'})).status, 200);
    assert.equal((await call({studentNumber:'1'})).status, 403);
    assert.equal((await call({studentNumber:1})).status, 400);
    const response = await call({studentNumber:'00001',termId:'demo-term',ranks:true});
    assert.equal(response.status,200);
    assert.equal(response.headers.get('Cache-Control'),'no-store');
    const data = await response.json();
    assert.deepEqual(data.summary,{points:18,possible:30,champions:1});
    assert.deepEqual(data.standings,{room:3,overall:6});
    assert.ok(data.works.some(w => w.score === 0));
    assert.ok(data.works.some(w => w.submitted && w.score === null));
    assert.ok(data.works.some(w => !w.submitted));
    assert.doesNotMatch(JSON.stringify(data), /demo-room-|demo-other-|00002/);
    const second = await (await call({studentNumber:'00002',termId:'demo-term'})).json();
    assert.equal(second.summary.points,15);
    process.env.VERCEL_ENV = 'production';
    assert.equal((await call({studentNumber:'00001'})).status,503);
    process.env.VERCEL_ENV = 'preview';
    process.env.STUDENT_PORTAL_PROJECT_ID = 'gradeflow-next';
    assert.equal((await call({studentNumber:'00001'})).status,503);
  } finally {
    for(const [key,value] of Object.entries(saved)) {
      if(value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('staff trial uses original academic records, rejects unauthorized staff and fails closed outside staging', async () => {
  const {readStaffStudentResults, staffTrialEnabled, staffGradeLookupEnabled} = await import('../lib/student-staff-results.ts');
  const base = {VERCEL:'1',VERCEL_ENV:'preview',STUDENT_PORTAL_PROJECT_ID:'radeflow-next-staging',STUDENT_PORTAL_SERVER_ENABLED:'true'};
  assert.equal(staffTrialEnabled(base),true);
  assert.equal(staffTrialEnabled({...base,VERCEL_ENV:'production'}),false);
  assert.equal(staffTrialEnabled({...base,STUDENT_PORTAL_PROJECT_ID:'gradeflow-next'}),false);
  const production = {...base,VERCEL_ENV:'production',STUDENT_PORTAL_PROJECT_ID:'gradeflow-next',STUDENT_PORTAL_SERVER_ENABLED:'false'};
  assert.equal(staffGradeLookupEnabled(production),false);
  assert.equal(staffGradeLookupEnabled({...production,STUDENT_STAFF_LOOKUP_PRODUCTION_ENABLED:'true'}),true);
  assert.equal(staffGradeLookupEnabled({...production,STUDENT_STAFF_LOOKUP_PRODUCTION_ENABLED:'true',STUDENT_PORTAL_PROJECT_ID:'radeflow-next-staging'}),false);
  assert.equal(staffGradeLookupEnabled({...production,STUDENT_STAFF_LOOKUP_PRODUCTION_ENABLED:'true',VERCEL:'0'}),false);
  const studentId = 'staff-trial-student', admin = 'staff-trial-admin', teacher = 'staff-trial-teacher';
  const termId = 'staff-trial-term', course = 'staff-trial-course', subject = 'staff-trial-subject';
  const prefix = 'teachingAssignments/' + course;
  const batch = db.batch();
  batch.set(db.doc('portalConfig/student'),{enabled:true});
  batch.set(db.doc('profiles/'+admin),{active:true,role:'super_admin'});
  batch.set(db.doc('profiles/'+teacher),{active:true,role:'teacher'});
  batch.set(db.doc('students/'+studentId),{code:'007001',active:true});
  batch.set(db.doc('terms/'+termId),{name:'Synthetic staff term'});
  batch.set(db.doc('subjects/'+subject),{name:'Synthetic subject'});
  batch.set(db.doc(prefix),{termId,subjectId:subject,roomId:'staff-trial-room'});
  batch.set(db.doc(prefix+'/roster/'+studentId),{studentId,active:true});
  for(const id of ['graded','pending','missing']) batch.set(db.doc(prefix+'/work/'+id),{active:true,title:id,maxScore:10});
  batch.set(db.doc(prefix+'/work/graded/submissions/'+studentId),{studentId,submitted:true,score:0});
  batch.set(db.doc(prefix+'/work/pending/submissions/'+studentId),{studentId,submitted:true,score:null});
  await batch.commit();
  assert.equal(await readStaffStudentResults(db,teacher,'007001',termId),null);
  assert.equal(await readStaffStudentResults(db,'unknown-admin','007001',termId),null);
  assert.equal(await readStaffStudentResults(db,admin,'7001',termId),null);
  const data = await readStaffStudentResults(db,admin,'007001',termId,true);
  assert.deepEqual(data.summary,{points:0,possible:10,champions:1});
  assert.deepEqual(data.standings,{room:null,overall:null});
  assert.equal(data.works.length,3);
  const initial = await readStaffStudentResults(db,admin,'007001',undefined,false,true);
  assert.equal(initial.selectedTerm,termId);
  assert.ok(initial.terms.some(t=>t.id===termId));
  assert.deepEqual(initial.initialResult,await readStaffStudentResults(db,admin,'007001',termId));
  assert.equal(await readStaffStudentResults(db,teacher,'007001',undefined,false,true),null);
  assert.ok(data.works.some(w=>w.score===0));
  assert.ok(data.works.some(w=>w.submitted&&w.score===null));
  assert.ok(data.works.some(w=>!w.submitted));
  assert.equal((await db.doc('studentPortalOwners/'+studentId).get()).exists,false);
  await db.doc('profiles/'+admin).update({active:false});
  assert.equal(await readStaffStudentResults(db,admin,'007001',termId),null);
  await db.doc('profiles/'+admin).update({active:true});
  await db.doc('students/staff-trial-duplicate').set({code:'007001',active:true});
  assert.equal(await readStaffStudentResults(db,admin,'007001',termId),null);
});

test('staff Sakura Hall sync uses current active teacher roster, preserves tied places and returns no peer identity', async () => {
  const {readStaffStudentResults} = await import('../lib/student-staff-results.ts');
  const {staffHallBoard} = await import('../lib/student-staff-hall.ts');
  const {summarize,place} = await import('../lib/ranking.ts');
  const termId='hall-sync-term', courseId='hall-sync-course', studentId='hall-sync-own', peer='hall-sync-peer', other='hall-sync-other', admin='hall-sync-admin';
  const base='teachingAssignments/'+courseId;
  const batch=db.batch();
  batch.set(db.doc('portalConfig/student'),{enabled:true});
  batch.set(db.doc('profiles/'+admin),{active:true,role:'admin'});
  batch.set(db.doc('students/'+studentId),{active:true,code:'008888'});
  batch.set(db.doc('terms/'+termId),{name:'Hall sync term'});
  batch.set(db.doc(base),{active:true,termId,roomId:'hall-room',subjectId:'hall-subject'});
  batch.set(db.doc('subjects/hall-subject'),{name:'Hall subject'});
  const students=[{id:studentId,name:'A'},{id:peer,name:'B private peer'},{id:other,name:'C private peer'}];
  for(const s of students)batch.set(db.doc(base+'/roster/'+s.id),{studentId:s.id,active:true,name:s.name});
  const submissions=students.map((s,i)=>({id:s.id,submitted:i<2,score:i===0?0:i===1?10:null}));
  batch.set(db.doc(base+'/work/w1'),{active:true,title:'Hall work',maxScore:10});
  for(const sub of submissions)batch.set(db.doc(base+'/work/w1/submissions/'+sub.id),{studentId:sub.id,submitted:sub.submitted,score:sub.score});
  await batch.commit();
  const courses=[{id:courseId,roomId:'hall-room',students,work:[{id:'w1',maxScore:10,submissions}]}];
  const teacher=summarize(courses).students;
  const expected=staffHallBoard(courses,studentId);
  assert.equal(expected.rank,place(teacher,teacher.findIndex(row=>row.id===studentId)));
  assert.deepEqual(expected.podium.map(row=>row.rank),[1,1,3]);
  const result=await readStaffStudentResults(db,admin,'008888',termId,true);
  assert.deepEqual(result.standings,{room:1,overall:1});
  assert.deepEqual(result.hall,{room:expected,overall:expected});
  const ranksOnly=await readStaffStudentResults(db,admin,'008888',termId,true,false,true);
  assert.deepEqual(ranksOnly,{standings:result.standings,hall:result.hall});
  assert.equal(await readStaffStudentResults(db,'unknown-admin','008888',termId,true,false,true),null);
  assert.equal(await readStaffStudentResults(db,admin,'008888',termId,false,false,true),null);
  assert.equal(await readStaffStudentResults(db,admin,'008888',undefined,true,false,true),null);
  assert.equal(await readStaffStudentResults(db,admin,'008888',termId,true,true,true),null);
  // Ranking refresh must not need to read the student's historical score projection.
  await db.doc('studentPortalMemberships/'+studentId+'/terms/'+termId+'/courses/'+courseId).set({windows:'malformed'});
  assert.deepEqual(await readStaffStudentResults(db,admin,'008888',termId,true,false,true),ranksOnly);
  await db.doc('studentPortalMemberships/'+studentId+'/terms/'+termId+'/courses/'+courseId).delete();

  assert.doesNotMatch(JSON.stringify(result.hall),/hall-sync-peer|private peer/);
  assert.equal((await readStaffStudentResults(db,admin,'008888',termId,false)).hall,undefined);
  assert.equal(await readStaffStudentResults(db,'unknown-admin','008888',termId,true),null);
  assert.equal((await db.doc('studentPortalOwners/'+studentId).get()).exists,false);
});
