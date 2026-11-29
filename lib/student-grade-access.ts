import {createHash, randomBytes} from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {parseStudentProjectionWork, validStudentProjectionId, validStudentProjectionLabel} from './student-projection-document.ts';

const lifetimeMs = 30 * 24 * 60 * 60 * 1000;
const configPath = 'portalConfig/student';
const codeHash = (code: string) => createHash('sha256').update(code).digest('hex');
const validHash = (hash: unknown): hash is string => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash);

export async function manageGradeCode(db: Firestore, studentId: string, issue: boolean) {
  if (!validStudentProjectionId(studentId)) throw Error('Invalid student');
  const code = issue ? randomBytes(16).toString('base64url') : null;
  const expiresAt = Date.now() + lifetimeMs;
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
    const hash = codeHash(code);
    tx.create(db.doc('studentGradeAccessCodes/' + hash), {studentId, expiresAt});
    tx.set(index, {hash});
  });
  return code ? {code, expiresAt} : null;
}

export async function readGradesWithCode(db: Firestore, code: string, termId?: string) {
  if (!/^[A-Za-z0-9_-]{22}$/.test(code) || (termId !== undefined && !validStudentProjectionId(termId))) return null;
  const hash = codeHash(code);
  return db.runTransaction(async tx => {
    const grant = await tx.get(db.doc('studentGradeAccessCodes/' + hash));
    const studentId = grant.get('studentId');
    const expiresAt = grant.get('expiresAt');
    if (!validStudentProjectionId(studentId) ||
        !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return null;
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
      return {terms: snapshot.docs.map(doc => {
        const label = doc.get('label');
        if (!validStudentProjectionId(doc.id) || !validStudentProjectionLabel(label)) throw Error('Invalid term');
        return {id: doc.id, label};
      }).sort((a, b) => b.id.localeCompare(a.id, 'en', {numeric: true}))};
    }

    const term = await tx.get(terms.doc(termId));
    if (!term.exists) return null;
    const snapshot = await tx.get(term.ref.collection('works').limit(450));
    if (snapshot.size >= 450) throw Error('Too many grades');
    const graded = snapshot.docs.map(doc => parseStudentProjectionWork(doc.id, doc.data())).filter(work => work.score !== null);
    const missingLabels = [...new Set(graded.filter(work => !work.subjectName).map(work => work.course).filter(validStudentProjectionId))];
    const subjects = missingLabels.length ? await tx.getAll(...missingLabels.map(id => db.doc('subjects/' + id))) : [];
    const labels = new Map(subjects.map(doc => [doc.id, doc.get('name')]));
    return {works: graded.map(({id, course, title, score, maxScore, subjectName}) => {
      const label = subjectName ?? labels.get(course);
      return {id, course, title, score, maxScore, ...(validStudentProjectionLabel(label) ? {subjectName:label} : {})};
    })};
  }, {readOnly: true});
}
