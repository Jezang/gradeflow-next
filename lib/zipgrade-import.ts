import {matchesExamPeriod,type ExamPeriod} from './exam-entry.ts';
import {previewExam,type ExamRoster} from './exam-import-preview.ts';
import type {RoundingMode} from './score-rounding.ts';
export const ZIPGRADE_HEADERS=['QuizName','Class','FirstName','LastName','ZipGradeID','ExternalID','EarnedPoints','PossiblePoints','PercentCorrect','QuizCreated','DataExported','KeyVersion'] as const;
export type ZipFile={headers:string[];rows:string[][]};
export type ZipRoster=ExamRoster&{no?:number;name?:string};
export function isZipGrade(f:ZipFile){return ZIPGRADE_HEADERS.every(h=>f.headers.includes(h))}
export function normalizeZipRoom(raw:string){
 const s=raw.normalize('NFKC').trim().replace(/\s+/g,'').toLowerCase();
 const m=s.match(/^(?:ม\.?|m\.?)?(\d{1,2})\/(\d{1,2})$/);
 return m&&Number(m[1])>0&&Number(m[2])>0?Number(m[1])+'/'+Number(m[2]):null;
}
export function zipMetadata(f:ZipFile){
 if(!isZipGrade(f))throw Error('ไม่ใช่หัวตาราง ZipGrade ที่รองรับ');
 const col=(h:string)=>f.headers.indexOf(h);
 const groups=new Map<string,number>();const quizzes=new Set<string>();const maxima=new Set<number>();
 for(const row of f.rows){
  const room=normalizeZipRoom(row[col('Class')]??''),quiz=(row[col('QuizName')]??'').trim(),raw=(row[col('PossiblePoints')]??'').trim(),max=Number(raw);
  if(!room||!quiz||!/^\d+(?:\.\d+)?$/.test(raw)||!Number.isFinite(max)||max<=0||max>10000)throw Error('ชื่อห้อง ชื่อข้อสอบ หรือคะแนนเต็มไม่ถูกต้อง');
  groups.set(room,(groups.get(room)??0)+1);quizzes.add(quiz);maxima.add(max);
 }
 if(quizzes.size!==1||maxima.size!==1)throw Error('ไฟล์มีหลายข้อสอบหรือคะแนนเต็มไม่ตรงกัน กรุณาแยกไฟล์');
 return {quiz:[...quizzes][0],rawMax:[...maxima][0],rooms:[...groups].map(([room,count])=>({room,count}))};
}
export function previewZipGrade(input:{file:ZipFile;room:string;mode:'roll'|'id';roster:ZipRoster[];targetMax:number;decimals:number;confirmed:boolean;numberingReady:boolean;rounding?:RoundingMode;threshold?:number}){
 const {file,mode,roster,targetMax,decimals,confirmed,numberingReady}=input;
 const meta=zipMetadata(file),room=normalizeZipRoom(input.room);
 if(!confirmed||!room||!meta.rooms.some(r=>r.room===room)||!['roll','id'].includes(mode))throw Error('ต้องยืนยันห้องเรียนและวิธีจับคู่ก่อน');
 const col=(h:string)=>file.headers.indexOf(h),byNo=new Map<number,string>();
 if(mode==='roll'){
  if(!numberingReady)throw Error('ยังไม่ได้ตรวจสอบเลขที่จากทะเบียนห้อง');
  for(const r of roster){if(r.no===undefined)continue;if(!Number.isSafeInteger(r.no)||r.no<1||r.no>500||byNo.has(r.no))throw Error('เลขที่ในทะเบียนไม่ถูกต้องหรือซ้ำ');byNo.set(r.no,r.id)}
  if(!byNo.size)throw Error('กรุณากำหนดเลขที่ใน GradeFlow ก่อน');
 }
 const ids=new Set(roster.map(r=>r.id)),rows:string[][]=[],matched=new Map<string,string[]>(),unmatched:{external:string;name:string;reason:string}[]=[];
 let outside=0;
 for(const row of file.rows){
  if(normalizeZipRoom(row[col('Class')])!==room){outside++;continue}
  const external=row[col('ExternalID')].trim(),name=[row[col('FirstName')],row[col('LastName')]].map(x=>x.trim()).filter(Boolean).join(' ');
  const id=mode==='roll'?(/^\d{1,3}$/.test(external)?byNo.get(Number(external)):undefined):(/^\d{5}$/.test(external)&&ids.has(external)?external:undefined);
  if(!id){unmatched.push({external,name,reason:external?'ไม่พบเลขที่/รหัสในทะเบียน':'ExternalID ว่าง'});continue}
  rows.push([id,row[col('EarnedPoints')]]);const names=matched.get(id)??[];names.push(name);matched.set(id,names);
 }
 const result=previewExam({rows,idCol:0,scoreCol:1,rawMax:meta.rawMax,targetMax,decimals,roster,rounding:input.rounding,threshold:input.threshold});
 return {...result,outside,unmatched,meta,results:result.results.map(r=>({...r,sourceNames:matched.get(r.id)??[],name:roster.find(x=>x.id===r.id)?.name??'',no:roster.find(x=>x.id===r.id)?.no}))};
}

// Explicit review selection, not a grade-write payload. Only numerically valid proposals are eligible.
type ZipPreview=ReturnType<typeof previewZipGrade>;
export function zipReviewKey(preview:ZipPreview,room:string,targetMax:number,mode:'roll'|'id',policy:{mode:string;decimals:number;threshold:number}){
 return JSON.stringify([normalizeZipRoom(room),targetMax,mode,policy.mode,policy.decimals,policy.threshold,preview.meta.quiz,preview.meta.rawMax,
  preview.results.map(r=>[r.id,r.no,r.name,r.sourceNames,r.previous,r.raw,r.converted,r.proposed,r.state]),preview.unmatched,preview.outside]);
}
export function buildZipReview(preview:ZipPreview,selected:readonly string[],room:string,targetMax:number,confirmed:boolean){
 const normalized=normalizeZipRoom(room);
 if(!confirmed||!normalized||!Number.isFinite(targetMax)||targetMax<=0||targetMax>10000||!selected.length||selected.length>500||new Set(selected).size!==selected.length)throw Error('กรุณายืนยันรายการตรวจคะแนน');
 const byId=new Map(preview.results.map(r=>[r.id,r]));
 if(byId.size!==preview.results.length||!preview.meta.rooms.some(r=>r.room===normalized))throw Error('รายชื่อหรือห้องไม่ถูกต้อง');
 const entries=selected.map(id=>{
  const r=byId.get(id);
  if(!r||!['proposed','conflict'].includes(r.state)||typeof r.proposed!=='number'||!Number.isFinite(r.proposed)||r.proposed<0||r.proposed>targetMax||typeof r.raw!=='number'||!Number.isFinite(r.raw)||r.raw<0||r.raw>preview.meta.rawMax||r.previous===r.proposed)throw Error('พบรายการที่ไม่สามารถเลือกได้');
  return {id,previous:r.previous,raw:r.raw,proposed:r.proposed,state:r.state};
 });
 return {version:1,kind:'zipgrade-review-only',writeStatus:'not-written',room:normalized,quiz:preview.meta.quiz,rawMax:preview.meta.rawMax,targetMax,entries};
}

// Bind the review to the actual selected teaching assignment and work, not a guessed CSV title.
export type ZipExamTarget={courseId:string;workId:string;subject:string;term:string;room:string;title:string;period:ExamPeriod|null;max:number};
export function validateZipExamTarget(target:ZipExamTarget,room:string,max:number,quiz:string){
 const safe=(v:unknown)=>typeof v==='string'&&v.trim().length>0&&v.length<=300&&!/[\u0000-\u001f\u007f]/.test(v);
 if(![target.courseId,target.workId,target.subject,target.term,target.room,target.title,quiz].every(safe)||
    !normalizeZipRoom(room)||normalizeZipRoom(target.room)!==normalizeZipRoom(room)||target.max!==max||!Number.isFinite(max)||max<=0||max>10000||
    ![null,'midterm','final'].includes(target.period))throw Error('ขอบเขตงานสอบไม่ถูกต้อง');
 if(target.period!==null){
  if(!matchesExamPeriod(target.title,target.period))throw Error('ชื่องานไม่ตรงกับประเภทสอบที่เลือก');
  const opposite=target.period==='midterm'?'final':'midterm';
  if(matchesExamPeriod(quiz,opposite))throw Error('ชื่อข้อสอบใน ZipGrade ตรงกับประเภทสอบอีกช่วงหนึ่ง');
 }
 return {...target,room:normalizeZipRoom(room)!};
}
export function buildScopedZipReview(preview:ZipPreview,selected:readonly string[],target:ZipExamTarget,confirmed:boolean){
 const scope=validateZipExamTarget(target,target.room,target.max,preview.meta.quiz);
 const result=buildZipReview(preview,selected,scope.room,scope.max,confirmed);
 return {...result,target:scope,bonusPolicy:'separate-term-bonus-not-imported' as const};
}
