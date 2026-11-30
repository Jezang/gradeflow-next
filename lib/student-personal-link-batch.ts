import {createHash,randomBytes} from 'node:crypto';
import type {Firestore} from 'firebase-admin/firestore';
import {validStudentProjectionId,validStudentProjectionLabel} from './student-projection-document.ts';
import {viewingWindowPath,viewingWindowStatus} from './student-viewing-window.ts';
import {validPersonalLink} from './student-personal-link.ts';
const profileAllowed=(p:{get:(key:string)=>unknown})=>p.get('active')===true&&['admin','super_admin'].includes(String(p.get('role')));
const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
export async function listPersonalLinkCourses(db:Firestore,uid:string){
 if(!validStudentProjectionId(uid))return null;
 return db.runTransaction(async tx=>{
  const p=await tx.get(db.doc('profiles/'+uid));if(!profileAllowed(p))return null;
  const courses=await tx.get(db.collection('teachingAssignments').where('active','==',true).limit(501));
  if(courses.size>500)throw Error('Too many courses');
  return courses.docs.map(d=>({id:d.id,room:d.get('roomId'),term:d.get('termId'),subject:d.get('subjectId')})).filter(c=>validStudentProjectionId(c.id)&&validStudentProjectionLabel(c.room)&&validStudentProjectionLabel(c.term)&&validStudentProjectionLabel(c.subject)).sort((a,b)=>(a.term+' '+a.room+' '+a.subject).localeCompare(b.term+' '+b.room+' '+b.subject,'th',{numeric:true}));
 },{readOnly:true});
}
export async function issueClassroomPersonalLinks(db:Firestore,uid:string,courseId:string,clock=Date.now){
 if(!validStudentProjectionId(uid)||!validStudentProjectionId(courseId))return null;
 return db.runTransaction(async tx=>{
  const [profile,config,window,course]=await tx.getAll(db.doc('profiles/'+uid),db.doc('portalConfig/student'),db.doc(viewingWindowPath),db.doc('teachingAssignments/'+courseId));
  if(!profileAllowed(profile)||config.get('enabled')!==true||course.get('active')!==true)return null;
  const schedule=viewingWindowStatus(window.data(),clock());if(schedule.state==='closed'||schedule.closesAt===null)return null;
  const storedVersion=window.get('version'),version=typeof storedVersion==='string'&&/^[a-f0-9]{32}$/.test(storedVersion)?storedVersion:randomBytes(16).toString('hex');
  const roster=await tx.get(course.ref.collection('roster').where('active','==',true).limit(101));
  if(!roster.size||roster.size>100||roster.docs.some(d=>!validStudentProjectionId(d.id)||d.get('studentId')!==d.id))return null;
  const ids=roster.docs.map(d=>d.id),students=await tx.getAll(...ids.map(id=>db.doc('students/'+id))),indexes=await tx.getAll(...ids.map(id=>db.doc('studentPersonalScoreLinkIndex/'+id)));
  const codes=students.map(d=>d.get('code'));
  if(students.some(d=>d.get('active')!==true)||codes.some(c=>typeof c!=='string'||!/^\d{1,32}$/.test(c))||new Set(codes).size!==codes.length)return null;
  // Require unambiguous delivery identifiers across the entire school.
  for(let i=0;i<codes.length;i+=10){
   const matches=await Promise.all(codes.slice(i,i+10).map(code=>tx.get(db.collection('students').where('code','==',code).limit(2))));
   if(matches.some((m,j)=>m.size!==1||m.docs[0].id!==ids[i+j]))return null;
  }
  const expiresAt=schedule.closesAt;if(clock()>=expiresAt)return null;
  const items=ids.map((id,i)=>({id,studentNumber:codes[i] as string,token:randomBytes(32).toString('hex')}));
  if(storedVersion!==version)tx.set(db.doc(viewingWindowPath),{version},{merge:true});
  items.forEach((item,i)=>{
   const previous=indexes[i].get('hash');if(validPersonalLink(previous))tx.delete(db.doc('studentPersonalScoreLinks/'+previous));
   const digest=hash(item.token);
   tx.create(db.doc('studentPersonalScoreLinks/'+digest),{studentId:item.id,version,expiresAt});
   tx.set(indexes[i].ref,{hash:digest});
  });
  return {expiresAt,links:items.map(({studentNumber,token})=>({studentNumber,token})).sort((a,b)=>a.studentNumber.localeCompare(b.studentNumber,'en',{numeric:true}))};
 });
}
