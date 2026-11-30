import type {Firestore,Transaction,QuerySnapshot} from 'firebase-admin/firestore';
import {parseClassroomNumbers,mergeClassroomNumbers,validClassroomId,type ClassroomNumber} from './classroom-numbering.ts';
// Use only complete, validated copies of legacy roster records from this exact teaching assignment.
// A missing or conflicting archived number is never guessed from the student ID.
async function archivedNumbers(db:Firestore,tx:Transaction,courseId:string,roster:QuerySnapshot):Promise<ClassroomNumber[]>{
 const active=roster.docs.filter(d=>d.get('active')===true&&d.get('studentId')===d.id);
 if(!active.length)return [];
 const archives=await tx.get(db.collection('legacyArchives/'+courseId+'/assignments').limit(3));
 if(!archives.size)return [];
 const candidates:ClassroomNumber[][]=[];
 for(const archive of archives.docs){
  const rows=await tx.get(archive.ref.collection('students').limit(501));
  if(rows.size>500||rows.size!==archive.get('studentCount'))continue;
  const byId=new Map(rows.docs.map(d=>[d.id,d]));
  const numbers=active.map(d=>{const row=byId.get(d.id),raw=row?.get('no');return {id:d.id,no:row?.get('name')===d.get('name')&&typeof raw==='string'&&/^\\d{1,3}$/.test(raw.trim())?Number(raw):NaN}});
  const valid=parseClassroomNumbers(numbers);
  if(valid)candidates.push(valid);
 }
 if(!candidates.length||candidates.some(rows=>JSON.stringify(rows)!==JSON.stringify(candidates[0])))return [];
 return candidates[0];
}
export async function classroomNumbers(db:Firestore,uid:string,courseId:string,changes?:ClassroomNumber[],expected?:ClassroomNumber[]){
 if(!validClassroomId(uid)||!validClassroomId(courseId))return {status:400,body:{error:'Invalid input'}};
 return db.runTransaction(async tx=>{
 const [profile,course]=await tx.getAll(db.doc('profiles/'+uid),db.doc('teachingAssignments/'+courseId));
 const role=profile.get('role'),admin=role==='admin'||role==='super_admin',room=course.get('roomId'),term=course.get('termId');
 if(profile.get('active')!==true||course.get('active')!==true||(!admin&&(role!=='teacher'||course.get('teacherUid')!==uid))||!validClassroomId(room)||!validClassroomId(term)||(changes!==undefined&&!admin))return {status:403,body:{error:'Forbidden'}};
 const ref=db.doc('classroomNumbering/'+term+'/rooms/'+room);
 const [stored,roster]=await Promise.all([tx.get(ref),tx.get(db.collection('teachingAssignments/'+courseId+'/roster').limit(501))]);
 if(roster.size>500)return {status:409,body:{error:'Incomplete roster'}};
 const active=new Set(roster.docs.filter(d=>d.get('active')===true&&d.get('studentId')===d.id).map(d=>d.id));
 const current=stored.exists?parseClassroomNumbers(stored.get('numbers')):await archivedNumbers(db,tx,courseId,roster);
 if(!current)return {status:409,body:{error:'Invalid stored numbers'}};
 const scoped=current.filter(row=>active.has(row.id));
 if(changes===undefined)return {status:200,body:{numbers:scoped}};
 const parsed=parseClassroomNumbers(changes),baseline=parseClassroomNumbers(expected);
 if(!parsed||!parsed.length||!baseline||parsed.some(r=>!active.has(r.id)))return {status:400,body:{error:'Invalid roster numbers'}};
 if(JSON.stringify(baseline)!==JSON.stringify(scoped))return {status:409,body:{error:'Numbers changed; reload'}};
 const next=mergeClassroomNumbers(current,parsed);
 if(!next)return {status:409,body:{error:'Duplicate classroom number'}};
 tx.set(ref,{numbers:next,updatedBy:uid,updatedAt:new Date()});
 return {status:200,body:{numbers:next.filter(row=>active.has(row.id))}};
 });
}
