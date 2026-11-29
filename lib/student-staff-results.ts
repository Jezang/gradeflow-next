import type {Firestore, DocumentReference, Query} from 'firebase-admin/firestore';
import {adminSourceAdapter} from './student-admin-source-adapter.ts';
import {readStudentProjectionSource} from './student-projection-source.ts';
import {planStudentProjection} from './student-projection-plan.ts';
import {validStudentProjectionId, validStudentProjectionLabel, parseStudentProjectionWork} from './student-projection-document.ts';
import {publishedStudentSummary, readPublishedRanks} from './student-published-results.ts';

export function staffTrialEnabled(env: NodeJS.ProcessEnv) {
  return env.VERCEL === '1' && env.VERCEL_ENV === 'preview' &&
    env.STUDENT_PORTAL_PROJECT_ID === 'radeflow-next-staging' &&
    env.STUDENT_PORTAL_SERVER_ENABLED === 'true';
}

// Separate opt-in: enabling staff lookup never enables the student-account routes.
export function staffGradeLookupEnabled(env: NodeJS.ProcessEnv) {
  return staffTrialEnabled(env) || (
    env.VERCEL === '1' && env.VERCEL_ENV === 'production' &&
    env.STUDENT_PORTAL_PROJECT_ID === 'gradeflow-next' &&
    env.STUDENT_STAFF_LOOKUP_PRODUCTION_ENABLED === 'true'
  );
}

export async function readStaffStudentResults(db: Firestore, uid: string, studentNumber: string, termId?: string, ranks = false, initial = false) {
  if (!validStudentProjectionId(uid) || !/^[0-9]{1,32}$/.test(studentNumber) ||
      (termId !== undefined && !validStudentProjectionId(termId))) return null;
  return db.runTransaction(async tx => {
    const [profile, config] = await tx.getAll(db.doc('profiles/' + uid),db.doc('portalConfig/student'));
    if (profile.get('active') !== true || !['super_admin','admin'].includes(profile.get('role')) ||
        config.get('enabled') !== true) return null;
    const matches = await tx.get(db.collection('students').where('code','==',studentNumber).limit(2));
    if (matches.size !== 1 || matches.docs[0].get('active') !== true) return null;
    const studentId = matches.docs[0].id;
    if (!validStudentProjectionId(studentId)) return null;
    let termList: {id:string;label:string}[]|undefined;
    if (termId === undefined) {
      const terms = await tx.get(db.collection('terms').limit(101));
      if (terms.size > 100) throw Error('Too many terms');
      termList = terms.docs.map(doc => {
        const label = doc.get('name');
        if (!validStudentProjectionId(doc.id) || !validStudentProjectionLabel(label)) throw Error('Invalid term');
        return {id:doc.id,label};
      }).sort((a,b) => b.id.localeCompare(a.id,'en',{numeric:true}));
      if (!initial || !termList.length) return {terms:termList, ...(initial?{initialResult:null,selectedTerm:''}:{})};
      termId = termList[0].id;
    }
    const term = await tx.get(db.doc('terms/' + termId));
    if (!term.exists) return null;
    const source = adminSourceAdapter(db,{getDocument:ref=>tx.get(ref as DocumentReference),getQuery:query=>tx.get(query as unknown as Query)});
    const result = await readStudentProjectionSource(source,studentId,termId);
    const works = planStudentProjection(studentId,termId,result.rows);
    // A published rank is comparable only when the student's projection matches the source.
    let standings: {room:number|null;overall:number|null}|null = ranks ? {room:null,overall:null} : null;
    if (ranks && works.length) {
      const owner = await tx.get(db.doc('studentPortalOwners/' + studentId));
      const ownerUid = owner.get('uid');
      if (owner.get('studentId') === studentId && validStudentProjectionId(ownerUid)) {
        const [binding,published] = await tx.getAll(db.doc('studentPortalBindings/' + ownerUid),db.doc('studentPortalViews/' + ownerUid + '/terms/' + termId));
        if (published.exists && binding.get('active') === true && binding.get('studentId') === studentId && binding.get('uid') === ownerUid) {
          const snap = await tx.get(published.ref.collection('works').limit(450));
          const signature = (items: typeof works) => JSON.stringify(items.map(w=>[w.id,w.submitted,w.score,w.maxScore]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
          if (snap.size < 450 && signature(snap.docs.map(doc=>parseStudentProjectionWork(doc.id,doc.data()))) === signature(works)) {
            standings = await readPublishedRanks(db,tx,studentId,termId,works);
          }
        }
      }
    }
    const resultData = {summary:publishedStudentSummary(works),standings,works:works.map(({id,title,course,subjectName,score,maxScore,submitted,attendance}) =>
      ({id,title,subject:subjectName ?? course,score,maxScore,submitted,...(attendance?{attendance}:{})}))};
    return termList ? {terms:termList, selectedTerm:termId,initialResult:resultData}:resultData;
  },{readOnly:true});
}
