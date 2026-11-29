import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {deleteApp, initializeApp} from 'firebase-admin/app';
import {getFirestore, Timestamp} from 'firebase-admin/firestore';
import {readStaffStudentResults} from '../lib/student-staff-results.ts';

assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^127\.0\.0\.1:\d{1,5}$/);
const projectId = 'demo-gradeflow-perf-' + randomUUID().slice(0,8);
const app = initializeApp({projectId});
const db = getFirestore(app);
const term = 'synthetic-term';
const staff = 'synthetic-admin';
const code = '00001';
const people = Array.from({length:30}, (_, i) => 'synthetic-student-' + i);
const courses = 4;
const works = 12;
const samples = 20;

async function seed() {
  let batch = db.batch();
  let pending = 0;
  async function write(path, data) {
    batch.set(db.doc(path), data);
    if (++pending === 400) {
      await batch.commit();
      batch = db.batch();
      pending = 0;
    }
  }
  await write('portalConfig/student', {enabled:true});
  await write('profiles/' + staff, {active:true,role:'admin'});
  await write('terms/' + term, {name:'Synthetic term'});
  await write('students/' + people[0], {active:true,code});
  for (let course = 0; course < courses; course++) {
    const subjectId = 'subject-' + course;
    const path = 'teachingAssignments/course-' + course;
    await write('subjects/' + subjectId, {name:'Synthetic subject ' + course});
    await write(path, {active:true,roomId:'synthetic-room',subjectId,termId:term});
    for (const studentId of people) {
      await write(path + '/roster/' + studentId, {active:true,studentId,name:studentId});
    }
    for (let work = 0; work < works; work++) {
      const assignment = path + '/work/work-' + work;
      const updatedAt = Timestamp.fromMillis(Date.UTC(2026, 10, 1 + work));
      await write(assignment, {active:true,title:'Synthetic work ' + work,maxScore:10,createdAt:updatedAt});
      for (const [index, studentId] of people.entries()) {
        if ((index + work) % 4 !== 0) {
          await write(assignment + '/submissions/' + studentId, {studentId,submitted:true,score:index % 11,updatedAt});
        }
      }
    }
  }
  if (pending) await batch.commit();
}

function percentile(values, p) {
  return Math.round([...values].sort((a,b) => a-b)[Math.ceil(p * values.length) - 1]);
}

async function measure(mode, count) {
  const durations = [];
  let readsPerRequest;
  for (let i = 0; i < count; i++) {
    const reads = {queryCalls:0,queryDocuments:0,documentCalls:0,batchCalls:0,documentReferences:0};
    const instrumented = {
      doc: db.doc.bind(db),
      collection: db.collection.bind(db),
      runTransaction: (operation, options) => db.runTransaction(tx => operation({
        async get(ref) {
          const snap = await tx.get(ref);
          if (typeof snap.size === 'number') {
            reads.queryCalls++;
            reads.queryDocuments += Math.max(1,snap.size);
          } else {
            reads.documentCalls++;
            reads.documentReferences++;
          }
          return snap;
        },
        getAll(...refs) {
          reads.batchCalls++;
          reads.documentReferences += refs.length;
          return tx.getAll(...refs);
        },
      }), options),
    };
    const start = performance.now();
    const result = mode === 'initial'
      ? await readStaffStudentResults(instrumented,staff,code,undefined,false,true)
      : await readStaffStudentResults(instrumented,staff,code,term,true,false,true);
    durations.push(performance.now() - start);
    if (mode === 'initial') {
      assert.equal(result.initialResult.works.length,courses * works);
      assert.equal(result.initialResult.standings,null);
    } else {
      assert.equal(typeof result.standings.room,'number');
      assert.equal(typeof result.standings.overall,'number');
      assert.equal(result.works,undefined);
      assert.doesNotMatch(JSON.stringify(result),/synthetic-student/);
    }
    if (readsPerRequest) assert.deepEqual(reads,readsPerRequest);
    readsPerRequest = reads;
  }
  return {
    firstRequestMs:Math.round(durations[0]),
    warmMedianMs:percentile(durations.slice(1),0.5),
    warmP95Ms:percentile(durations.slice(1),0.95),
    ...readsPerRequest,
    estimatedDocumentReads:readsPerRequest.queryDocuments + readsPerRequest.documentReferences,
    requestWrites:0,
  };
}

try {
  await seed();
  console.log(JSON.stringify({
    environment:'loopback Firestore emulator, application source lookup only',
    students:people.length,courses,worksPerCourse:works,samplesPerScenario:samples,
    initial:await measure('initial',samples),
    rankOnly:await measure('rank',samples),
  },null,2));
} finally {
  await deleteApp(app);
}
