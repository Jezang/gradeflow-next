import {createHash, createHmac, randomInt} from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {parseStudentProjectionWork, validStudentProjectionId, validStudentProjectionLabel} from './student-projection-document.ts';

import {studentSignInAttemptCount, studentSignInWindowMs, studentSignInAttemptsPerShard, studentSignInShardCount} from './student-sign-in.ts';
import {publishedStudentSummary, readPublishedRanks} from './student-published-results.ts';

export const validGradeCode = (value: unknown): value is string => typeof value === 'string' && /^[0-9]{20}$/.test(value);
const lifetimeMs = 30 * 24 * 60 * 60 * 1000;
const configPath = 'portalConfig/student';
const codeHash = (code: string) => createHash('sha256').update(code).digest('hex');
function digest(code: string, key: Buffer) {
  if (key.length !== 32) throw Error('Invalid grade access key');
  return createHmac('sha256', key).update(code).digest('hex');
}

function generateCode() {
  return Array.from({length: 4}, () => String(randomInt(100_000)).padStart(5, '0')).join('');
}

const validHash = (hash: unknown): hash is string => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash);

export async function manageGradeCode(db: Firestore, studentId: string, issue: boolean, key: Buffer, window?: {opensAt: number; closesAt: number}) {
  if (!validStudentProjectionId(studentId)) throw Error('Invalid student');
  const code = issue ? generateCode() : null;
  const now = Date.now();
  const expiresAt = window?.closesAt ?? now + lifetimeMs;
  if (window && (!Number.isSafeInteger(window.opensAt) || !Number.isSafeInteger(expiresAt) ||
    expiresAt <= window.opensAt || expiresAt <= now || expiresAt > now + lifetimeMs)) throw Error('Invalid access window');
  const index = db.doc('studentGradeAccessByStudent/' + studentId);
  await db.runTransaction(async tx => {
    const [state, config, student] = await tx.getAll(index, db.doc(configPath), db.doc('students/' + studentId));
    if (issue && (config.get('enabled') !== true || student.get('active') !== true)) throw Error('Unavailable');
    if (issue) {
      const ownerRef = db.doc('studentPortalOwners/' + studentId);
      const owner = await tx.get(ownerRef);
      const uid = owner.exists ? owner.get('uid') : 'grade-view-' + codeHash(studentId);
      if (!validStudentProjectionId(uid) || (owner.exists && owner.get('studentId') !== studentId)) throw Error('Invalid owner');
      const bindingRef = db.doc('studentPortalBindings/' + uid);
      const binding = await tx.get(bindingRef);
      if (owner.exists) {
        if (binding.get('uid') !== uid || binding.get('studentId') !== studentId || binding.get('active') !== true) throw Error('Invalid binding');
      } else {
        if (binding.exists) throw Error('Projection already bound');
        // Existing publication and auto-sync need an owner and binding, not a Firebase Auth user.
        tx.create(ownerRef, {uid, studentId});
        tx.create(bindingRef, {uid, studentId, active: true});
      }
    }
    const previous = state.get('hash');
    if (validHash(previous)) tx.delete(db.doc('studentGradeAccessCodes/' + previous));
    if (!code) {
      tx.delete(index);
      return;
    }
    const hash = digest(code, key);
    tx.create(db.doc('studentGradeAccessCodes/' + hash), {studentId, expiresAt, ...(window && {opensAt: window.opensAt})});
    tx.set(index, {hash});
  });
  return code ? {code, expiresAt} : null;
}

export async function readGradesWithCode(db: Firestore, code: string, key: Buffer, termId?: string, ranks = false, requireWindow = false) {
  if (!validGradeCode(code) || (termId !== undefined && !validStudentProjectionId(termId))) return null;
  const hash = digest(code, key);
  const shard = Number.parseInt(hash.slice(0, 2), 16) % studentSignInShardCount;
  const limit = db.doc('studentGradeAccessLimits/' + shard);
  const allowed = await db.runTransaction(async tx => {
    const state = await tx.get(limit);
    const bucket = Math.floor(Date.now() / studentSignInWindowMs);
    const attempts = studentSignInAttemptCount(state.data(), bucket);
    if (attempts >= studentSignInAttemptsPerShard) return false;
    tx.set(limit, {bucket, attempts: attempts + 1});
    return true;
  });
  if (!allowed) return 'limited';
  return db.runTransaction(async tx => {
    const grant = await tx.get(db.doc('studentGradeAccessCodes/' + hash));
    const studentId = grant.get('studentId');
    const expiresAt = grant.get('expiresAt');
    const opensAt = grant.get('opensAt');
    const now = Date.now();
    if (!validStudentProjectionId(studentId) ||
        !Number.isSafeInteger(expiresAt) || expiresAt <= now ||
        ((requireWindow || opensAt !== undefined) && (!Number.isSafeInteger(opensAt) || opensAt > now))) return null;
    const [index, owner, student, config] = await tx.getAll(db.doc('studentGradeAccessByStudent/' + studentId),
      db.doc('studentPortalOwners/' + studentId), db.doc('students/' + studentId), db.doc(configPath));
    const uid = owner.get('uid');
    if (config.get('enabled') !== true || index.get('hash') !== hash || student.get('active') !== true ||
        owner.get('studentId') !== studentId || !validStudentProjectionId(uid)) return null;
    const binding = await tx.get(db.doc('studentPortalBindings/' + uid));
    if (binding.get('active') !== true || binding.get('uid') !== uid || binding.get('studentId') !== studentId) return null;

    const terms = db.collection('studentPortalViews/' + uid + '/terms');
    if (termId === undefined) {
      const snapshot = await tx.get(terms.limit(101));
      if (snapshot.size > 100) throw Error('Too many terms');
      return {...(opensAt !== undefined && {expiresAt}), terms: snapshot.docs.map(doc => {
        const label = doc.get('label');
        if (!validStudentProjectionId(doc.id) || !validStudentProjectionLabel(label)) throw Error('Invalid term');
        return {id: doc.id, label};
      }).sort((a, b) => b.id.localeCompare(a.id, 'en', {numeric: true}))};
    }

    const term = await tx.get(terms.doc(termId));
    if (!term.exists) return null;
    const snapshot = await tx.get(term.ref.collection('works').limit(450));
    if (snapshot.size >= 450) throw Error('Too many grades');
    const works = snapshot.docs.map(doc => parseStudentProjectionWork(doc.id, doc.data()));
    const missingLabels = [...new Set(works.filter(work => !work.subjectName).map(work => work.course).filter(validStudentProjectionId))];
    const subjects = missingLabels.length ? await tx.getAll(...missingLabels.map(id => db.doc('subjects/' + id))) : [];
    const labels = new Map(subjects.map(doc => [doc.id, doc.get('name')]));
    const standings = ranks ? await readPublishedRanks(db, tx, studentId, termId, works) : null;
    return {
      ...(opensAt !== undefined && {expiresAt}),
      summary: publishedStudentSummary(works),
      standings,
      works: works.map(({id, course, title, score, maxScore, subjectName, submitted, attendance}) => {
        const label = subjectName ?? labels.get(course) ?? course;
        return {id, title, score, maxScore, submitted, attendance, subject: validStudentProjectionLabel(label) ? label : course};
      }),
    };
  }, {readOnly: true});
}
