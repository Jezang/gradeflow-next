import {createHash} from 'node:crypto';
import {Timestamp} from 'firebase-admin/firestore';
import {allowedPath, equalBackup} from '../lib/backup.ts';
import {parseStudentProjectionWork, validStudentProjectionLabel} from '../lib/student-projection-document.ts';
import {parseStudentMembershipWindows} from '../lib/student-membership-windows.ts';

const FORMAT = 'gradeflow-recovery-v2';
const MAX_DOCUMENTS = 400;
export const MAX_RECOVERY_BYTES = 3 * 1024 * 1024;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const PROJECT = /^[a-z][a-z0-9-]{4,62}$/;
const DIGEST = /^[a-f0-9]{64}$/;
// V1.1 receipt recovery is an explicitly bounded synthetic extension.
const IMPORT_PROJECTS = new Set(['demo-gradeflow','demo-gradeflow-import']);
const PRODUCTION_IMPORT_PROJECT = 'gradeflow-next';
function requireRecoveryWriteTarget(project) {
  const host=/^(127\.0\.0\.1|localhost):([1-9]\d{0,4})$/.exec(process.env.FIRESTORE_EMULATOR_HOST ?? '');
  if (!/^demo-[a-z0-9-]+$/.test(project) || !host || Number(host[2])>65535 || process.env.NODE_ENV==='production' || process.env.VERCEL==='1') throw Error('Recovery writes require isolated loopback emulator');
}
const importReceiptPath = path => {
  const parts = typeof path === 'string' ? path.split('/') : [];
  return parts.length === 6 && parts[0] === 'teachingAssignments' && parts[2] === 'work' && parts[4] === 'importReceipts';
};
function requireImportRecovery(project) {
  const host = /^127\.0\.0\.1:([1-9]\d{0,4})$/.exec(process.env.FIRESTORE_EMULATOR_HOST ?? '');
  if (!IMPORT_PROJECTS.has(project) || !host || Number(host[1]) > 65535 ||
      process.env.VERCEL === '1' || process.env.NODE_ENV === 'production') throw Error('Import receipt recovery requires isolated loopback emulator');
}
const workPath = path => {
  const parts = path.split('/');
  return parts[0] === 'teachingAssignments' && parts[2] === 'work' && parts.length >= 4 ? parts.slice(0,4).join('/') : null;
};
const comparePaths = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const orderedRows = rows => [...rows].sort((a,b) => comparePaths(a.path,b.path));
const kind = path => {
  if (typeof path !== 'string') return null;
  const parts = path.split('/');
  if (parts.length % 2 || !parts.every(part => ID.test(part) && !/^__.*__$/.test(part))) return null;
  const [root,, nested,, leaf] = parts;
  if (parts.length === 2 && ['studentPortalOwners','studentPortalBindings'].includes(root)) return 'account';
  if (root === 'studentPortalViews' && nested === 'terms' &&
      (parts.length === 4 || parts.length === 6 && leaf === 'works')) return 'projection';
  if (root === 'studentPortalMemberships' && nested === 'terms' && parts.length === 6 && leaf === 'courses') return 'academic';
  if (root === 'studentPortalEnrollments' && nested === 'terms' && parts.length === 4) return 'academic';
  if (root === 'teachingAssignments' && nested === 'work' && parts.length === 6 && leaf === 'attendance') return 'academic';
  if (importReceiptPath(path)) return 'academic';
  if (allowedPath(path) && !['profiles','teacherRequests'].includes(root)) return 'academic';
  return null;
};

export function wire(value, decode = false, depth = 0) {
  if (depth > 20) throw Error('Data exceeds nesting limit');
  if (value === null || typeof value === 'string' || typeof value === 'boolean' ||
      typeof value === 'number' && Number.isFinite(value)) return value;
  if (!decode && value instanceof Timestamp) {
    return {$type:'timestamp',seconds:value.seconds,nanoseconds:value.nanoseconds};
  }
  if (Array.isArray(value)) return value.map(item => wire(item,decode,depth+1));
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) throw Error('Unsupported field type');
  if (Object.hasOwn(value,'$type')) {
    if (!decode || value.$type !== 'timestamp' || Object.keys(value).length !== 3 ||
        !Number.isSafeInteger(value.seconds) || !Number.isInteger(value.nanoseconds)) throw Error('Invalid timestamp');
    return new Timestamp(value.seconds,value.nanoseconds);
  }
  return Object.fromEntries(Object.entries(value).map(([key,item]) => {
    if (/^(?:__proto__|constructor|prototype)$|password|secret|credential|token|verifier|activation|hash|salt|private.?key/i.test(key)) {
      throw Error('Unsupported or sensitive field');
    }
    return [key,wire(item,decode,depth+1)];
  }));
}

function canonical(value) {
  if (Array.isArray(value)) return '['+value.map(canonical).join(',')+']';
  if (value && typeof value === 'object') {
    return '{'+Object.keys(value).sort().map(key => JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
  }
  return JSON.stringify(value);
}

const digest = value => createHash('sha256').update(canonical(value)).digest('hex');

function inventory(path,data) {
  const [root,id,,,,workId] = path.split('/');
  if (root === 'studentPortalOwners' || root === 'studentPortalBindings') {
    if (typeof data.uid !== 'string' || !ID.test(data.uid) || typeof data.studentId !== 'string' || !ID.test(data.studentId) ||
        id !== (root === 'studentPortalOwners' ? data.studentId : data.uid)) throw Error('Invalid account mapping');
    if (root === 'studentPortalOwners') return {uid:data.uid,studentId:data.studentId};
    if (typeof data.active !== 'boolean') throw Error('Invalid account state');
    return {uid:data.uid,studentId:data.studentId,active:data.active};
  }
  if (workId) return parseStudentProjectionWork(workId,data);
  if (!validStudentProjectionLabel(data.label)) throw Error('Invalid projection label');
  return {label:data.label};
}

function verifyRows(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_DOCUMENTS) throw Error('Invalid document count');
  const seen = new Set();
  for (const {path,data} of rows) {
    if (typeof path !== 'string' || !kind(path) || seen.has(path) || !data ||
        Object.getPrototypeOf(data) !== Object.prototype) throw Error('Invalid or duplicate document');
    wire(data,true);
    if (kind(path) !== 'academic' && !equalBackup(data,inventory(path,data))) throw Error('Invalid inventory fields');
    seen.add(path);
  }
}

function timestampCompare(a,b) {
  const valid = t => t && t.$type === 'timestamp' && Object.keys(t).length === 3 &&
      Number.isSafeInteger(t.seconds) && Number.isInteger(t.nanoseconds) && t.nanoseconds >= 0 && t.nanoseconds < 1e9;
  if (!valid(a) || !valid(b)) throw Error('Invalid import receipt timestamp');
  return a.seconds === b.seconds ? Math.sign(a.nanoseconds-b.nanoseconds) : Math.sign(a.seconds-b.seconds);
}

export function receiptRows(path,data) {
  const fields = ['version','digest','actor','count','rowIds','updatedIds','state','committedAt'];
  const validId = id => typeof id === 'string' && ID.test(id) && !/^__.*__$/.test(id);
  const orderedUniqueIds = ids => Array.isArray(ids) && ids.every((id,i) => validId(id) && (!i || comparePaths(ids[i-1],id)<0));
  if (Object.keys(data).length !== fields.length || !fields.every(key => Object.hasOwn(data,key)) ||
      data.version !== 1 || typeof data.digest !== 'string' || !DIGEST.test(data.digest) || !validId(data.actor) || data.state !== 'committed' ||
      !Number.isInteger(data.count) || data.count < 1 || data.count > 50 ||
      !orderedUniqueIds(data.rowIds) || data.rowIds.length !== data.count ||
      !orderedUniqueIds(data.updatedIds) || data.updatedIds.some(id => !data.rowIds.includes(id))) {
    throw Error('Invalid import receipt');
  }
  timestampCompare(data.committedAt,data.committedAt);
  const work = workPath(path), course = work.split('/').slice(0,2).join('/'), operation = path.split('/')[5];
  return data.rowIds.map(id => ({
    student:'students/'+id,roster:course+'/roster/'+id,submission:work+'/submissions/'+id,
    audit:data.updatedIds.includes(id) ? work+'/submissions/'+id+'/history/import_'+operation : null,
  }));
}

export function validateReceiptRows(project,rows) {
  const receipts = rows.filter(row => importReceiptPath(row.path));
  // Legacy hosted archives cannot establish V1.1 receipt completeness.
  // An import audit in a selected row is sufficient to fail closed even if
  // the original receipt has already been lost.
  if (project === PRODUCTION_IMPORT_PROJECT && rows.some(({path,data}) => {
    const parts=path.split('/');
    return parts[0]==='teachingAssignments' && parts[2]==='work' && parts[4]==='submissions' &&
      (parts.length===8 ? parts[7].startsWith('import_') : typeof data.auditId==='string' && data.auditId.startsWith('import_'));
  })) throw Error('Production import evidence requires dedicated recovery');
  if (!receipts.length && !IMPORT_PROJECTS.has(project)) return;
  requireImportRecovery(project);
  const documents = new Map(rows.map(row => [row.path,row.data]));
  for (const {path,data} of receipts) {
    const work = documents.get(workPath(path));
    if (!work || !Number.isFinite(work.maxScore) || work.maxScore <= 0) throw Error('Missing import receipt work');
    for (const ref of receiptRows(path,data)) {
      const studentId = ref.student.split('/')[1];
      const submission = documents.get(ref.submission), roster = documents.get(ref.roster);
      if (!documents.has(ref.student) || roster?.studentId !== studentId || submission?.studentId !== studentId)
        throw Error('Incomplete import receipt score scope');
      const order = timestampCompare(submission.updatedAt,data.committedAt);
      if (order < 0 || (order === 0 && (submission.updatedBy !== data.actor || submission.submitted !== true ||
          typeof submission.score !== 'number' || !Number.isFinite(submission.score) ||
          submission.score < 0 || submission.score > work.maxScore))) throw Error('Import receipt score mismatch');
      if (ref.audit) {
        const audit = documents.get(ref.audit);
        if (!audit || audit.actor !== data.actor || timestampCompare(audit.at,data.committedAt) !== 0 ||
            audit.afterSubmitted !== true || typeof audit.afterScore !== 'number' || !Number.isFinite(audit.afterScore) ||
            audit.afterScore < 0 || audit.afterScore > work.maxScore ||
            (order === 0 && (submission.auditId !== ref.audit.split('/').at(-1) || submission.score !== audit.afterScore)))
          throw Error('Import receipt history mismatch');
      } else if (order === 0 && submission.auditId != null) throw Error('Import receipt create mismatch');
    }
  }
  // Parsed histories cannot silently lose their corresponding receipt.
  for (const {path,data} of rows) {
    const parts=path.split('/');
    if (parts[0] !== 'teachingAssignments' || parts[2] !== 'work' || parts[4] !== 'submissions') continue;
    const auditId=parts.length===8 ? parts[7] : data.auditId;
    if (typeof auditId !== 'string' || !auditId.startsWith('import_')) continue;
    const receipt=documents.get(workPath(path)+'/importReceipts/'+auditId.slice(7));
    if (!receipt?.updatedIds?.includes(parts[5])) throw Error('Missing matching import receipt');
  }
}

async function checkLiveReceiptCoverage(db,tx,paths) {
  const hostedImportProject=db.projectId===PRODUCTION_IMPORT_PROJECT;
  if (!hostedImportProject && !IMPORT_PROJECTS.has(db.projectId) && !paths.some(importReceiptPath)) return;
  if (!hostedImportProject || paths.some(importReceiptPath)) requireImportRecovery(db.projectId);
  const included=new Set(paths);
  for (const work of new Set(paths.map(workPath).filter(Boolean))) {
    const receipts=await tx.get(db.doc(work).collection('importReceipts').limit(MAX_DOCUMENTS+1));
    if (hostedImportProject && receipts.docs.length) throw Error('Production import evidence requires dedicated recovery');
    if (receipts.docs.some(doc => !included.has(doc.ref.path))) throw Error('Incomplete import receipt export or restore scope');
  }
}

function createManifest(project, rows, capturedAt, source) {
  if (typeof capturedAt !== 'string' || !Number.isFinite(Date.parse(capturedAt)) ||
      new Date(capturedAt).toISOString() !== capturedAt || !['firestore','legacy-selection'].includes(source)) {
    throw Error('Invalid capture metadata');
  }
  verifyRows(rows);
  validateReceiptRows(project,rows);
  const manifest = {format:FORMAT,project,database:'(default)',capturedAt,source,count:rows.length,rows:orderedRows(rows)};
  const checksum = digest(manifest);
  if (Buffer.byteLength(JSON.stringify({...manifest,checksum})) > MAX_RECOVERY_BYTES) throw Error('Manifest exceeds byte limit');
  return {...manifest,checksum};
}

export function validateManifest(raw,project) {
  if (!PROJECT.test(project) || raw?.format !== FORMAT || raw.project !== project || raw.database !== '(default)' ||
      !DIGEST.test(raw.checksum ?? '')) throw Error('Manifest format or target mismatch');
  const expected = createManifest(project,raw.rows,raw.capturedAt,raw.source);
  if (!equalBackup(raw,expected)) throw Error('Manifest integrity check failed');
  return expected;
}

// Paths are an explicit operator-approved scope. The query runs at one read timestamp.
export async function exportRecovery(db,paths) {
  if (!Array.isArray(paths) || !paths.length || paths.length > MAX_DOCUMENTS ||
      new Set(paths).size !== paths.length || paths.some(path => typeof path !== 'string' || !kind(path))) {
    throw Error('Invalid export scope');
  }
  if (paths.some(importReceiptPath)) requireImportRecovery(db.projectId);
  return db.runTransaction(async tx => {
    await checkLiveReceiptCoverage(db,tx,paths);
    const snapshots = await tx.getAll(...paths.map(path => db.doc(path)));
    const rows = snapshots.map(snap => {
      const path = snap.ref.path;
      if (!snap.exists) throw Error('Export scope includes a missing document');
      const data = snap.data();
      return {path,data:wire(kind(path) === 'academic' ? data : inventory(path,data))};
    });
    return createManifest(db.projectId,rows,snapshots[0].readTime.toDate().toISOString(),'firestore');
  },{readOnly:true});
}

export function convertLegacyRecovery(project,legacy) {
  if (!PROJECT.test(project) || legacy?.format !== 'gradeflow-firestore-v1' || legacy.project !== project ||
      !Array.isArray(legacy.rows) || !legacy.rows.length || legacy.rows.length > 5000) throw Error('Invalid legacy archive');
  // This function seals a reviewed selection. A v1 archive carries no integrity evidence.
  return createManifest(project,legacy.rows.map(({path,data}) => {
    if (typeof path !== 'string' || kind(path) !== 'academic' || !allowedPath(path)) throw Error('Unsupported legacy document');
    return {path,data};
  }),new Date().toISOString(),'legacy-selection');
}

function dependencies(path,data) {
  const [root,id,nested,workId,leaf,studentId] = path.split('/');
  const result = [];
  if (importReceiptPath(path)) {
    return [workPath(path),...receiptRows(path,data).flatMap(ref=>[ref.student,ref.roster,ref.submission,...(ref.audit?[ref.audit]:[])])];
  }
  const requireDocument = (collection, key) => {
    if (typeof key !== 'string' || !ID.test(key)) throw Error('Invalid document reference');
    result.push(collection+'/'+key);
  };
  if (root === 'teachingAssignments') {
    const course = root+'/'+id;
    if (!nested) {
      requireDocument('profiles',data.teacherUid);
      requireDocument('rooms',data.roomId);
      requireDocument('subjects',data.subjectId);
      requireDocument('terms',data.termId);
    } else {
      result.push(course);
      if (nested === 'roster') requireDocument('students',workId);
      if (leaf) result.push(course+'/work/'+workId,course+'/roster/'+studentId,'students/'+studentId);
    }
    if (path.split('/').length === 8) result.push(path.split('/').slice(0,6).join('/'));
    if (leaf === 'submissions' && path.split('/').length === 6 && data.auditId !== undefined) {
      requireDocument(path+'/history',data.auditId);
    }
  } else if (root === 'legacyArchives') {
    result.push('teachingAssignments/'+id);
    if (leaf) result.push(root+'/'+id+'/assignments/'+workId);
  } else if (root === 'studentPortalMemberships') {
    result.push('students/'+id,'terms/'+workId,'teachingAssignments/'+studentId);
    parseStudentMembershipWindows(data.windows);
  } else if (root === 'studentPortalEnrollments') {
    result.push('students/'+id,'terms/'+workId);
    requireDocument('rooms',data.roomId);
  }
  return result;
}

function validateAcademic(path,data,documents) {
  const [root,id,nested,workId,leaf,studentId,history] = path.split('/');
  if (root === 'teachingAssignments' && !nested &&
      id !== [data.teacherUid,data.roomId,data.subjectId,data.termId].join('__')) throw Error('Course identity mismatch');
  if (root === 'teachingAssignments' && nested === 'roster' && data.studentId !== workId) throw Error('Roster identity mismatch');
  if (root === 'studentPortalMemberships' && documents.get('teachingAssignments/'+studentId)?.termId !== workId) {
    throw Error('Membership term mismatch');
  }
  if (root !== 'teachingAssignments' || !leaf || importReceiptPath(path)) return;
  const max = documents.get(root+'/'+id+'/work/'+workId)?.maxScore;
  if (!Number.isFinite(max) || max <= 0) throw Error('Invalid assignment score limit');
  const scoreValid = (score,submitted) => typeof submitted === 'boolean' &&
    (score === null || submitted && typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= max);
  if (leaf === 'attendance' && (data.studentId !== studentId || !['absent','leave','missing'].includes(data.status))) {
    throw Error('Invalid attendance');
  }
  if (leaf === 'submissions' && !history && data.auditId !== undefined) {
    const audit = documents.get(path+'/history/'+data.auditId);
    if (audit?.afterScore !== data.score || audit?.afterSubmitted !== data.submitted) throw Error('Score history mismatch');
  }
  if (leaf === 'submissions' && (history
    ? !scoreValid(data.beforeScore,data.beforeSubmitted) || !scoreValid(data.afterScore,data.afterSubmitted)
    : data.studentId !== studentId || !scoreValid(data.score,data.submitted))) throw Error('Invalid submission or score history');
}

async function analyze(db,tx,manifest) {
  await checkLiveReceiptCoverage(db,tx,manifest.rows.map(row=>row.path));
  const academic = manifest.rows.filter(row => kind(row.path) === 'academic');
  const refs = new Set(manifest.rows.map(row => row.path));
  for (const {path,data} of academic) {
    for (const dependency of dependencies(path,data)) refs.add(dependency);
    if (path.startsWith('students/')) refs.add('studentPortalOwners/'+path.split('/')[1]);
  }
  const snapshots = new Map((await tx.getAll(...[...refs].map(path => db.doc(path)))).map(snap => [snap.ref.path,snap]));
  const documents = new Map(academic.map(row => [row.path,row.data]));
  const academicPaths = new Set(documents.keys());
  for (const [path,snap] of snapshots) {
    if (!documents.has(path) && snap.exists) documents.set(path,snap.data());
  }
  const report = {create:[],unchanged:[],conflict:[],inventory:[]};
  for (const {path,data} of manifest.rows) {
    const snap = snapshots.get(path);
    if (kind(path) !== 'academic') {
      report.inventory.push({path,status:!snap.exists ? 'missing' :
        equalBackup(data,wire(inventory(path,snap.data()))) ? 'unchanged' : 'changed'});
      continue;
    }
    const required = dependencies(path,data);
    const owner = path.startsWith('students/') && snapshots.get('studentPortalOwners/'+path.split('/')[1]);
    if (required.some(dep => dep.startsWith('profiles/') ? !documents.has(dep) : !academicPaths.has(dep)) ||
        required.some(dep => dep.startsWith('profiles/') && snapshots.get(dep).get('active') !== true) ||
        (!snap.exists && owner && owner.exists) || (snap.exists && !equalBackup(data,wire(snap.data())))) {
      report.conflict.push(path);
      continue;
    }
    validateAcademic(path,data,documents);
    report[snap.exists ? 'unchanged' : 'create'].push(path);
  }
  const revision = [...snapshots].filter(([path]) => kind(path) === 'academic' ||
      path.startsWith('profiles/') || path.startsWith('studentPortalOwners/'))
    .map(([path,snap]) => [path,snap.updateTime ? wire(snap.updateTime) : null])
    .sort(([a],[b]) => comparePaths(a,b));
  const approval = digest({checksum:manifest.checksum,report,revision});
  return {report,approval};
}

export async function previewRecovery(db,raw) {
  const manifest = validateManifest(raw,db.projectId);
  return db.runTransaction(tx => analyze(db,tx,manifest),{readOnly:true});
}

export async function applyRecovery(db,raw,approval) {
  requireRecoveryWriteTarget(db.projectId);
  if (!DIGEST.test(approval ?? '')) throw Error('A preview approval is required');
  const manifest = validateManifest(raw,db.projectId);
  const journal = db.doc('backupRecoveryOperations/'+approval);
  return db.runTransaction(async tx => {
    const prior = await tx.get(journal);
    if (prior.exists) {
      if (prior.get('checksum') !== manifest.checksum || prior.get('status') !== 'applied') throw Error('Approval already used');
      return {created:prior.get('paths').length,replayed:true};
    }
    const plan = await analyze(db,tx,manifest);
    if (plan.report.conflict.length || plan.approval !== approval) throw Error('Conflict or stale preview');
    const paths = plan.report.create;
    if (!paths.length) return {created:0,replayed:false};
    const byPath = new Map(manifest.rows.map(row => [row.path,row.data]));
    for (const path of paths) tx.create(db.doc(path),wire(byPath.get(path),true));
    tx.create(journal,{checksum:manifest.checksum,status:'applied',paths});
    return {created:paths.length,replayed:false};
  });
}

export async function rollbackRecovery(db,approval) {
  requireRecoveryWriteTarget(db.projectId);
  if (!DIGEST.test(approval ?? '')) throw Error('Invalid operation ID');
  const journal = db.doc('backupRecoveryOperations/'+approval);
  return db.runTransaction(async tx => {
    const record = await tx.get(journal);
    if (record.get('status') === 'rolled-back') return {removed:0,replayed:true};
    const paths = record.get('paths');
    if (record.get('status') !== 'applied' || !Array.isArray(paths) || !paths.length ||
        paths.length > MAX_DOCUMENTS || paths.some(path => kind(path) !== 'academic')) throw Error('Invalid recovery journal');
    // Never roll back recovered scores while an unreversed receipt for their work remains.
    // This conservative check is only enabled for synthetic import projects.
    await checkLiveReceiptCoverage(db,tx,paths);
    const docs = await tx.getAll(...paths.map(path => db.doc(path)));
    if (docs.some(snap => !snap.updateTime?.isEqual(record.createTime))) throw Error('Recovered document changed; rollback refused');
    const created = new Set(paths);
    for (const snap of docs.filter(snap=>importReceiptPath(snap.ref.path))) {
      const refs=receiptRows(snap.ref.path,wire(snap.data()));
      if (refs.some(ref=>!created.has(ref.submission) || (ref.audit && !created.has(ref.audit))))
        throw Error('Import receipt still protects existing scores; rollback refused');
    }
    for (const snap of docs) {
      const path = snap.ref.path;
      const [root,id,nested,,leaf] = path.split('/');
      const children = root === 'teachingAssignments'
        ? (!nested ? ['roster','work'] : !leaf && nested === 'work' ? ['attendance','submissions',...(IMPORT_PROJECTS.has(db.projectId)?['importReceipts']:[])] :
          leaf === 'submissions' && path.split('/').length === 6 ? ['history'] : [])
        : root === 'legacyArchives' && path.split('/').length === 4 ? ['students'] : [];
      for (const collection of children) {
        const existing = await tx.get(snap.ref.collection(collection).limit(MAX_DOCUMENTS+1));
        if (existing.docs.some(child => !created.has(child.ref.path))) {
          throw Error('Dependent document exists; rollback refused');
        }
      }
      if (root === 'students' && (await tx.get(db.doc('studentPortalOwners/'+id))).exists) {
        throw Error('Account now linked; rollback refused');
      }
    }
    // Keep other writers quiesced. Cross-collection relationships are not covered by the descendant checks.
    for (const snap of docs) tx.delete(snap.ref);
    tx.update(journal,{status:'rolled-back'});
    return {removed:paths.length,replayed:false};
  });
}
