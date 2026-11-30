import type {Firestore} from 'firebase-admin/firestore';
import {projectionWorkId} from './student-source-mapper.ts';
import {StudentSyncForbidden} from './student-auto-sync.ts';
import {validStudentProjectionId} from './student-projection-document.ts';

const ownerLimit = 2000;
const projectionLimit = 400;

export async function archiveGroupedWork(db: Firestore, actor: string, courseId: string, workId: string) {
  if (![actor, courseId].every(validStudentProjectionId) || !/^multi_[A-Za-z0-9]{20}$/.test(workId)) {
    throw new StudentSyncForbidden();
  }
  return db.runTransaction(async tx => {
    const courseRef = db.collection('teachingAssignments').doc(courseId);
    const workRef = courseRef.collection('work').doc(workId);
    const [profileDoc, courseDoc, workDoc] = await tx.getAll(db.doc('profiles/' + actor), courseRef, workRef);
    const profile = profileDoc.data();
    const course = courseDoc.data();
    const work = workDoc.data();
    if (profile?.active !== true || course?.active !== true || !validStudentProjectionId(course.termId) ||
      !validStudentProjectionId(course.teacherUid) || !work || work.importPending === true || work.legacyId != null ||
      !(profile.role === 'admin' || profile.role === 'super_admin' ||
        (profile.role === 'teacher' && course.teacherUid === actor))) throw new StudentSyncForbidden();
    if (course.teacherUid !== actor && (await tx.get(db.doc('profiles/' + course.teacherUid))).get('active') !== true) {
      throw new StudentSyncForbidden();
    }
    if (work.active === false && work.archivedBy) return;
    if (work.active !== true) throw new StudentSyncForbidden();

    // Include historical and transferred students by resolving published owners independently of the current roster.
    const owners = await tx.get(db.collection('studentPortalOwners').limit(ownerLimit + 1));
    if (owners.size > ownerLimit) throw Error('Projection owner limit exceeded');
    const id = projectionWorkId(courseId, workId);
    const refs = new Map<string, FirebaseFirestore.DocumentReference>();
    for (const owner of owners.docs) {
      const uid = owner.get('uid');
      if (owner.get('studentId') !== owner.id || !validStudentProjectionId(uid)) throw Error('Invalid projection owner');
      const ref = db.doc('studentPortalViews/' + uid + '/terms/' + course.termId + '/works/' + id);
      refs.set(ref.path, ref);
    }
    const projections = refs.size ? (await tx.getAll(...refs.values())).filter(doc => doc.exists) : [];
    if (projections.length > projectionLimit) throw Error('Projection write limit exceeded');

    tx.update(workRef, {active: false, archivedBy: actor, archivedAt: new Date()});
    for (const doc of projections) tx.delete(doc.ref);
  });
}
