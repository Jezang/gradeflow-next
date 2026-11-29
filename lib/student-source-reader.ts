import {validStudentProjectionLabel} from './student-projection-document.ts';
import {mapTeacherWork} from './student-source-mapper.ts';
import type {MembershipWindow} from './student-historical-work';
import type {Attendance} from './work-tracking';
import type {SourceWork} from './student-projection-plan';
type Row=Record<string,unknown>;
type Doc={id:string;data:Row};
export interface TeacherSourceReader {
 get(path:string):Promise<Row|null>;
 listTermCourses(termId:string):Promise<{docs:readonly Doc[];complete:boolean}>;
 listWorks(courseId:string):Promise<{docs:readonly Doc[];complete:boolean}>;
 membershipWindows(studentId:string,termId:string,courseId:string):Promise<readonly MembershipWindow[]|undefined>;
 attendance(courseId:string,workId:string,studentId:string):Promise<Attendance|undefined>;
}
export async function readTeacherSource(reader:TeacherSourceReader,studentId:string,termId:string):Promise<{label:string;rows:SourceWork[];complete:true}>{
 const valid=(s:string)=>/^[A-Za-z0-9_-]{1,128}$/.test(s);
 if(!valid(studentId)||!valid(termId))throw Error('Invalid identity');
 const term=await reader.get('terms/'+termId);
 if(!term||typeof term.name!=='string'||!term.name.trim())throw Error('Missing term name');
 const courses=await reader.listTermCourses(termId);
 if(courses.complete!==true||courses.docs.length>500)throw Error('Incomplete courses');
 const rows:SourceWork[]=[];
 const labels=new Map<string,string>();
 for(let offset=0;offset<courses.docs.length;offset+=6){
 const batch=await Promise.all(courses.docs.slice(offset,offset+6).map(async course=>{
 const courseRows:SourceWork[]=[];
 if(!valid(course.id)||course.data.termId!==termId)throw Error('Invalid course scope');
 const base='teachingAssignments/'+course.id;
 const [roster,membershipWindows]=await Promise.all([reader.get(base+'/roster/'+studentId),reader.membershipWindows(studentId,termId,course.id)]);
 if(membershipWindows===undefined&&roster?.active!==true)return courseRows;
 if(membershipWindows!==undefined&&!membershipWindows.some(w=>w.studentId===studentId&&w.termId===termId&&w.courseId===course.id))return courseRows;
 const subjectId=course.data.subjectId;
 if(typeof subjectId==='string'&&valid(subjectId)&&!labels.has(subjectId)){
  const subject=await reader.get('subjects/'+subjectId);
  labels.set(subjectId,validStudentProjectionLabel(subject?.name)?subject.name:subjectId);
 }
 const works=await reader.listWorks(course.id);
 if(works.complete!==true||works.docs.length>500)throw Error('Incomplete work list');
 for(let index=0;index<works.docs.length;index+=8){
 const mapped=await Promise.all(works.docs.slice(index,index+8).map(async work=>{
 if(!valid(work.id))throw Error('Invalid work identity');
 if(work.data.active!==true)return null;
 const [submission,attendance]=await Promise.all([reader.get(base+'/work/'+work.id+'/submissions/'+studentId),reader.attendance(course.id,work.id,studentId)]);
 const row=mapTeacherWork({courseId:course.id,workId:work.id,studentId,termId,course:course.data,roster,work:work.data,submission,attendance,membershipWindows});
 if(row){
  const subjectName=labels.get(row.course);
  return subjectName&&subjectName!==row.course?{...row,subjectName}:row;
 }
 return null;
 }));
 for(const row of mapped)if(row)courseRows.push(row);
 if(courseRows.length>449)throw Error('Projection capacity exceeded');
 }
 return courseRows;
 }));
 for(const items of batch)rows.push(...items);
 if(rows.length>449)throw Error('Projection capacity exceeded');
 }
 return {label:term.name,rows,complete:true};
}
