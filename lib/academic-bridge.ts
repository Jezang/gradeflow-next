import {previewTermTotal,gradeFromTotal} from './term-total-preview.ts';
import {parseCriteria} from './smart-criteria.ts';
import type {RoundingPolicy} from './score-rounding.ts';
import type {GradeCategory} from './weighted-grade-preview.ts';
export type AcademicScope={course:string;term:string;room:string;subject:string};
export type AcademicRow={id:string;name:string;scores:GradeCategory[];percent:number|null};
export const ACADEMIC_HEADERS=['รหัสนักเรียน','ชื่อ','เก็บก่อนกลางภาค / 30','สอบกลางภาค / 20','เสริมกลางภาคที่ใช้','รวมกลางภาค / 50','เก็บหลังกลางภาค / 30','สอบปลายภาค / 20','เสริมปลายภาคที่ใช้','รวมปลายภาค / 50','รวมเดิม','รวมหลังเสริม','รวมหลังปัด','เกรดจำลอง','สถานะ'] as const;
const safeText=(s:string)=>typeof s==='string'&&s.trim().length>0&&s.length<=200&&!/[\u0000-\u001f\u007f]/.test(s);
export function academicPreview(input:{scope:AcademicScope;rows:readonly AcademicRow[];bonusEnabled:boolean;bonuses:Readonly<Record<string,{mid:string;final:string}>>;policy:RoundingPolicy;criteria:string}){
 const {scope,rows,bonuses,bonusEnabled,policy}=input,criteria=parseCriteria(input.criteria);
 if(!Object.values(scope).every(safeText)||!criteria||!rows.length||rows.length>500||new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>!/^\d{5}$/.test(r.id)||!safeText(r.name)))throw Error('ตรวจสอบขอบเขตรายวิชา รหัสนักเรียน และเกณฑ์');
 const output=rows.map(r=>{
  const bonus=Object.hasOwn(bonuses,r.id)?bonuses[r.id]:{mid:'',final:''};
  const result=previewTermTotal({scores:r.scores,percent:r.percent,standard:true,bonusEnabled,mid:bonus.mid,final:bonus.final,policy});
  const valid=result.valid&&r.scores.length===4;
  const values=[30,20,30,20].map((weight,i)=>{const s=r.scores[i];return s&&s.weight===weight&&s.complete&&Number.isFinite(s.earned)&&Number.isFinite(s.possible)&&s.possible>0&&s.earned>=0&&s.earned<=s.possible?weight*(s.earned/s.possible):null});
  const ready=valid&&values.every(v=>v!==null)&&result.rounded!==null;
  const status=!valid?'ตรวจข้อมูล':ready?'พร้อมตรวจทาน':'คะแนนยังไม่ครบ';
  return {ready,cells:[r.id,r.name,values[0],values[1],valid?result.mid?.applied??null:null,valid?result.mid?.total??null:null,values[2],values[3],valid?result.final?.applied??null:null,valid?result.final?.total??null:null,r.percent,ready?result.beforeRound:null,ready?result.rounded:null,ready?gradeFromTotal(result.rounded,criteria):null,status]};
 });
 return {rows:output,ready:output.filter(r=>r.ready).length,table:[['ภาคเรียน',scope.term],['รายวิชา',scope.subject],['ห้อง',scope.room],['ขอบเขต','ฉบับร่างตรวจทาน · '+scope.course+' · ไม่ใช่ไฟล์นำเข้า SGS ทางการ'],[...ACADEMIC_HEADERS],...output.map(r=>r.cells)]};
}
