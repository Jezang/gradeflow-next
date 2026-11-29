import type {Firestore, Transaction} from 'firebase-admin/firestore';
import type {StudentWork} from './student-foundation';
import {studentProgress} from './student-foundation.ts';
import {sakuraMilestones} from './student-sakura-progress.ts';
import {rank, place, type Summary} from './ranking.ts';
import {projectedCourseId} from './student-private-rank.ts';
import {parseStudentProjectionWork, validStudentProjectionId} from './student-projection-document.ts';

export function publishedStudentSummary(works: readonly StudentWork[]) {
  const progress = studentProgress(works);
  return {points: progress.points, possible: progress.possible, champions: sakuraMilestones(works).badges.length};
}

// Use the staff ranking formula, but only over active students with a published term.
export function publishedPlace(cohort: Summary[], ownId: string) {
  const ranked = rank(cohort);
  const index = ranked.findIndex(row => row.id === ownId);
  return index < 0 || ranked.length < 10 ? null : place(ranked, index);
}

function rankRow(id: string, works: readonly StudentWork[]): Summary {
  const {total, submitted, points, possible} = studentProgress(works);
  return {id, name: '', expected: total, submitted, points, maximum: possible, graded: sakuraMilestones(works).graded};
}

export async function readPublishedRanks(
  db: Firestore, tx: Transaction, studentId: string, termId: string, ownWorks: StudentWork[],
) {
  const unavailable = {room: null, overall: null};
  if (!ownWorks.length) return unavailable;
  const owners = await tx.get(db.collection('studentPortalOwners').limit(201));
  if (owners.size > 200) return unavailable;

  const cohort = [{id: studentId, works: ownWorks}];
  let workReads = ownWorks.length;
  const candidates = owners.docs.flatMap(owner => {
    const uid = owner.get('uid');
    if (owner.id === studentId || !validStudentProjectionId(owner.id) ||
        !validStudentProjectionId(uid) || owner.get('studentId') !== owner.id) return [];
    return [{id: owner.id, uid, term: db.doc(`studentPortalViews/${uid}/terms/${termId}`)}];
  });
  for (let offset = 0; offset < candidates.length; offset += 10) {
    const batch = candidates.slice(offset, offset + 10);
    const metadata = await tx.getAll(...batch.flatMap(({id, uid, term}) =>
      [term, db.doc('studentPortalBindings/' + uid), db.doc('students/' + id)]));
    const published = batch.filter(({id, uid}, index) => {
      const [publication, binding, student] = metadata.slice(index * 3, index * 3 + 3);
      return publication.exists && binding.get('active') === true && binding.get('uid') === uid &&
        binding.get('studentId') === id && student.get('active') === true;
    });
    if (!published.length) continue;
    const remaining = Math.min(450, 4001 - workReads);
    const snapshots = await Promise.all(published.map(({term}) => tx.get(term.collection('works').limit(remaining))));
    for (const [index, works] of snapshots.entries()) {
      if (works.size >= remaining || workReads + works.size > 4000) return unavailable;
      workReads += works.size;
      cohort.push({id: published[index].id, works: works.docs.map(doc => parseStudentProjectionWork(doc.id, doc.data()))});
    }
  }
  const overall = publishedPlace(cohort.map(row => rankRow(row.id, row.works)), studentId);
  const courseIds = new Set(cohort.flatMap(row => row.works.map(work => projectedCourseId(work.id))).filter(validStudentProjectionId));
  if (!courseIds.size || courseIds.size > 500) return {overall, room: null};
  const courses = await tx.getAll(...[...courseIds].map(id => db.doc('teachingAssignments/' + id)));
  const rooms = new Map(courses.filter(doc => doc.get('termId') === termId && validStudentProjectionId(doc.get('roomId')))
    .map(doc => [doc.id, doc.get('roomId') as string]));
  function roomOf(work: StudentWork) {
    return rooms.get(projectedCourseId(work.id) ?? '');
  }
  const ownRooms = new Set(ownWorks.map(roomOf));
  const [roomId] = ownRooms;
  if (ownRooms.size !== 1 || !roomId) return {overall, room: null};
  const room = publishedPlace(cohort.map(row => rankRow(row.id, row.works.filter(work => roomOf(work) === roomId))), studentId);
  return {overall, room};
}
