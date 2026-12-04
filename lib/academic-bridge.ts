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

/** Local clipboard preparation only. These are GradeFlow fields, not a verified SGS schema. */
export const SGS_COPY_FIELDS=[
 {key:'beforeMid',index:2,max:30,label:'เก็บก่อนกลางภาค / 30'},
 {key:'midExam',index:3,max:20,label:'สอบกลางภาค / 20'},
 {key:'afterMid',index:6,max:30,label:'เก็บหลังกลางภาค / 30'},
 {key:'finalExam',index:7,max:20,label:'สอบปลายภาค / 20'},
 {key:'midTotal',index:5,max:50,label:'รวมกลางภาคหลังเสริม / 50'},
 {key:'finalTotal',index:9,max:50,label:'รวมปลายภาคหลังเสริม / 50'},
 {key:'roundedTotal',index:12,max:100,label:'รวมหลังปัด / 100'},
] as const;
export function sgsClipboardPlan(data:ReturnType<typeof academicPreview>,targetIds:string,fieldKey:string,allowIncompleteOtherFields=false){
 const field=SGS_COPY_FIELDS.find(f=>f.key===fieldKey);
 if(!field)throw Error('เลือกช่องคะแนน');
 if(typeof targetIds!=='string'||targetIds.length>5000)throw Error('รายการรหัสไม่ถูกต้อง');
 const ids=targetIds.trim().split(/\r?\n/).map(v=>v.trim());
 if(ids.length!==data.rows.length||ids.length===0||ids.length>500||ids.some(id=>!/^\d{5}$/.test(id))||new Set(ids).size!==ids.length)throw Error('ต้องมีรหัสนักเรียน 5 หลักครบทั้งห้อง หนึ่งรหัสต่อบรรทัด ไม่ซ้ำ');
 const source=new Map(data.rows.map(row=>[String(row.cells[0]),row]));
 if(source.size!==data.rows.length||ids.some(id=>!source.has(id)))throw Error('รายชื่อไม่ตรงกับรายวิชาที่เลือก');
 const rows=ids.map(id=>{
  const row=source.get(id)!;const value=row.cells[field.index];
  if((!row.ready&&!(allowIncompleteOtherFields&&row.cells[14]==='คะแนนยังไม่ครบ'&&SGS_MOCK_KEYS.some(k=>k===fieldKey)))||typeof value!=='number'||!Number.isFinite(value)||value<0||value>field.max)throw Error('มีคะแนนไม่ครบหรือผิดปกติ ไม่สามารถคัดลอกทั้งห้องได้');
  const text=String(value);
  if(!/^\d+(?:\.\d{1,8})?$/.test(text))throw Error('คะแนนมีทศนิยมละเอียดเกิน 8 ตำแหน่ง โปรดตรวจและกำหนดวิธีปัดก่อนคัดลอก');
  return {id,name:String(row.cells[1]),value:text};
 });
 return {field,rows,values:rows.map(r=>r.value).join('\n'),keyed:rows.map(r=>r.id+'\t'+r.value).join('\n')};
}

/** Synthetic SGS rehearsal only. No external DOM, network or persistent writes. */
export const SGS_MOCK_KEYS=['beforeMid','midExam','afterMid','finalExam'] as const;
export type SgsMockKey=typeof SGS_MOCK_KEYS[number];
export type SgsMockRow={id:string;values:Record<SgsMockKey,string>};
export function sgsMockSource(){
 const scoreSets=[[28,18,25,17],[0,0,0,0],[24,15,29,20]];
 return academicPreview({scope:{course:'synthetic-demo',term:'DEMO',subject:'DEMO',room:'DEMO'},rows:scoreSets.map((earned,i)=>({id:String(i+1).padStart(5,'0'),name:'นักเรียนจำลอง '+(i+1),scores:[30,20,30,20].map((weight,j)=>({weight,earned:earned[j],possible:weight,complete:true})),percent:earned.reduce((a,b)=>a+b,0)})),bonusEnabled:false,bonuses:{},policy:{mode:'exact',decimals:0,threshold:.5},criteria:'80,75,70,65,60,55,50'});
}
export function sgsMockRows(scenario:'normal'|'conflict'|'duplicate'|'missing'='normal'):SgsMockRow[]{
 const ids=scenario==='duplicate'?['00003','00003','00001']:scenario==='missing'?['00003','00001']:['00003','00002','00001'];
 return ids.map((id,i)=>({id,values:{beforeMid:'',midExam:scenario==='conflict'&&i===0?'1':'',afterMid:'',finalExam:''}}));
}
export function sgsMockFill(target:readonly SgsMockRow[],fields:readonly SgsMockKey[]){
 if(!fields.length||new Set(fields).size!==fields.length||fields.some(f=>!SGS_MOCK_KEYS.includes(f)))throw Error('เลือกช่องคะแนนจำลองที่ถูกต้อง');
 const ids=target.map(r=>r.id).join('\n'),source=sgsMockSource();
 const plans=fields.map(f=>({key:f,plan:sgsClipboardPlan(source,ids,f)}));
 let filled=0,unchanged=0;
 const rows=target.map((row,i)=>{
  const values={...row.values};
  for(const {key,plan} of plans){
   const expected=plan.rows[i].value,existing=values[key];
   if(existing===expected){unchanged++;continue;}
   if(existing!=='')throw Error('พบคะแนนเดิมที่แตกต่าง · ไม่กรอกทับรายการใด');
   values[key]=expected;filled++;
  }
  return {id:row.id,values};
 });
 return {rows,filled,unchanged};
}

/** Rehearsal for the pictured multi-page SGS grid. All pages must be collected
 * before a plan is prepared; this never interacts with an external page. */
export function sgsMockPaginatedFill(pages:readonly (readonly SgsMockRow[])[],expectedPageCount:number,fields:readonly SgsMockKey[]){
 if(!Number.isInteger(expectedPageCount)||expectedPageCount<1||pages.length!==expectedPageCount||pages.some(page=>!page.length))throw Error('ตรวจรายชื่อให้ครบทุกหน้าก่อนกรอก');
 const result=sgsMockFill(pages.flat(),fields);
 let offset=0;
 return {...result,pages:pages.map(page=>{const rows=result.rows.slice(offset,offset+page.length);offset+=page.length;return rows})};
}
/** Picture-inspired English qualitative rehearsal, ten visible target headings.
 * Only 2,4,5 are eligible; missing values leave the destination untouched. */
export type SgsMockCharacterRow={id:string;values:readonly string[]};
export function sgsMockEnglishCharacterFill(target:readonly SgsMockCharacterRow[],source:readonly {id:string;levels:readonly (number|null)[]}[]){
 const fields=[2,4,5] as const;
 const validId=(id:string)=>/^\d{5}$/.test(id);
 if(!source.length||source.length>500||target.length!==source.length||source.some(r=>!validId(r.id)||r.levels.length!==3||r.levels.some(v=>v!==null&&(!Number.isInteger(v)||v<0||v>3)))||target.some(r=>!validId(r.id)||r.values.length!==10)||new Set(source.map(r=>r.id)).size!==source.length||new Set(target.map(r=>r.id)).size!==target.length)throw Error('รหัสหรือหัวข้อประเมินไม่ถูกต้อง');
 const byId=new Map(source.map(r=>[r.id,r.levels]));
 let filled=0,skipped=0;
 const rows=target.map(row=>{
  const levels=byId.get(row.id);if(!levels)throw Error('รายชื่อไม่ตรงกัน');
  const values=[...row.values];
  for(const [i,n] of fields.entries()){
   const v=levels[i];if(v===null){skipped++;continue;}
   const expected=String(v),existing=values[n-1];
   if(existing===expected){skipped++;continue;}
   if(existing!=='')throw Error('พบผลประเมินเดิมที่แตกต่าง · ไม่กรอกทับ');
   values[n-1]=expected;filled++;
  }
  return {id:row.id,values};
 });
 return {rows,filled,skipped};
}

/** Provisional numbered-slot planner. Source scores are raw assignment scores,
 * not weighted subtotals. Only exact maxima match; no implicit conversion. */
export type SgsSlot={number:number;max:number};
export type SgsAssignment={id:string;max:number;scores:Readonly<Record<string,number|null>>};
export type SgsSlotMapping={slot:number;assignmentId:string};
export type SgsSlotRow={id:string;values:Readonly<Record<number,string>>};
export function sgsNumberedSlotPlan(input:{sourceIds:readonly string[];assignments:readonly SgsAssignment[];slots:readonly SgsSlot[];mapping:readonly SgsSlotMapping[];target:readonly SgsSlotRow[]}){
 const {sourceIds,assignments,slots,mapping,target}=input;
 const unique=(a:readonly unknown[])=>new Set(a).size===a.length;
 const validId=(id:string)=>typeof id==='string'&&/^\d{5}$/.test(id);
 const validMax=(n:number)=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1000;
 if(!sourceIds.length||sourceIds.length>500||!sourceIds.every(validId)||!unique(sourceIds)||target.length!==sourceIds.length||!unique(target.map(r=>r.id))||target.some(r=>!validId(r.id)||!sourceIds.includes(r.id)))throw Error('รายชื่อนักเรียนไม่ตรงกันหรือรหัสซ้ำ');
 if(!slots.length||slots.length>9||!unique(slots.map(s=>s.number))||slots.some(s=>!Number.isInteger(s.number)||s.number<1||s.number>9||!validMax(s.max)))throw Error('ช่องคะแนนปลายทางไม่ถูกต้อง');
 if(!assignments.length||!unique(assignments.map(a=>a.id))||assignments.some(a=>typeof a.id!=='string'||!a.id.trim()||!validMax(a.max)||a.max===0))throw Error('ข้อมูลคะแนนเต็มของงานไม่ถูกต้อง');
 if(!mapping.length||!unique(mapping.map(m=>m.slot))||!unique(mapping.map(m=>m.assignmentId)))throw Error('ต้องจับคู่งานกับช่องโดยไม่ซ้ำ');
 const pairs=mapping.map(m=>{
  const slot=slots.find(s=>s.number===m.slot),assignment=assignments.find(a=>a.id===m.assignmentId);
  if(!slot||slot.max===0||!assignment||assignment.max!==slot.max)throw Error('ช่องปิดใช้งานหรือคะแนนเต็มไม่ตรงกัน');
  return {slot,assignment};
 });
 let filled=0,unchanged=0,missing=0;
 const rows=target.map(row=>{
  const values={...row.values};
  for(const {slot,assignment} of pairs){
   if(!Object.hasOwn(row.values,slot.number)||typeof row.values[slot.number]!=='string')throw Error('ไม่พบช่องคะแนนปลายทาง');
   if(!Object.hasOwn(assignment.scores,row.id))throw Error('ไม่พบข้อมูลต้นทางสำหรับนักเรียน');
   const score=assignment.scores[row.id];
   if(score===null){missing++;continue;}
   if(typeof score!=='number'||!Number.isFinite(score)||score<0||score>slot.max||!/^\d+(?:\.\d{1,8})?$/.test(String(score)))throw Error('คะแนนไม่ถูกต้องหรือทศนิยมเกินกำหนด');
   const existing=values[slot.number],expected=String(score);
   if(existing===expected){unchanged++;continue;}
   if(existing!=='')throw Error('พบคะแนนเดิมที่แตกต่าง · ยกเลิกแผนทั้งหมด');
   values[slot.number]=expected;filled++;
  }
  return {id:row.id,values};
 });
 return {rows,filled,unchanged,missing};
}

/** Four-component default for this teacher. Midterm/final can be prepared
 * independently before the other half is complete. No bonus redistribution. */
export const SGS_STANDARD_STAGES=['mid','final','all'] as const;
export type SgsStandardStage=typeof SGS_STANDARD_STAGES[number];
/** Compare an explicit prior roster snapshot (ID + four raw fields, no header).
 * Empty prior fields mean no previous score, never zero. This is not SGS sync status. */
export function sgsBaseline(data:ReturnType<typeof academicPreview>,raw:string){
 if(typeof raw!=='string'||raw.length>40000)throw Error('ข้อมูลคะแนนเดิมยาวเกินกำหนด');
 const lines=raw.replace(/\r\n/g,'\n').replace(/\n+$/,'').split('\n');
 const prior=new Map<string,(number|null)[]>(),sourceIds=new Set(data.rows.map(r=>String(r.cells[0])));
 const maxima=[30,20,30,20];
 if(lines.length!==sourceIds.size||sourceIds.size!==data.rows.length||!lines.length)throw Error('คะแนนเดิมต้องมีรหัสครบทั้งห้อง');
 for(const line of lines){
  const [id,...cells]=line.split('\t');
  if(!/^\d{5}$/.test(id)||!sourceIds.has(id)||prior.has(id)||cells.length!==4)throw Error('คะแนนเดิมต้องเป็นรหัสไม่ซ้ำ + 4 ช่องตามลำดับ 30–20–30–20');
  const values=cells.map((cell,i)=>{const t=cell.trim();if(t==='')return null;if(!/^\d+(?:\.\d{1,8})?$/.test(t)||Number(t)>maxima[i])throw Error('คะแนนเดิมไม่ถูกต้อง');return Number(t)});
  prior.set(id,values);
 }
 return prior;
}
/** Local score snapshot; raw four fields only, no names or credentials. */
export function sgsScoreSnapshot(data:ReturnType<typeof academicPreview>){
 const ids=data.rows.map(r=>String(r.cells[0]));
 if(!ids.length||ids.length>500||new Set(ids).size!==ids.length||ids.some(id=>!/^\d{5}$/.test(id)))throw Error('รายชื่อไม่ถูกต้อง');
 const fields=SGS_MOCK_KEYS.map(k=>SGS_COPY_FIELDS.find(f=>f.key===k)!);
 return data.rows.map(r=>{
  if(r.cells[14]==='ตรวจข้อมูล')throw Error('มีข้อมูลคะแนนผิดปกติ');
  return [String(r.cells[0]),...fields.map(f=>{
   const v=r.cells[f.index];if(v===null)return '';
   if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>f.max||!/^\d+(?:\.\d{1,8})?$/.test(String(v)))throw Error('คะแนนไม่ถูกต้องหรือทศนิยมเกินกำหนด');
   return String(v);
  })].join('\t');
 }).join('\n');
}
export type SgsChangeFilter='changed'|'unchanged';
export function sgsStandardPlan(data:ReturnType<typeof academicPreview>,targetIds:string,stage:SgsStandardStage,selectedIds?:readonly string[],selectedFields?:readonly SgsMockKey[],baseline?:string,changeFilter:SgsChangeFilter='changed'){
 if(!SGS_STANDARD_STAGES.includes(stage))throw Error('เลือกช่วงคะแนนให้ถูกต้อง');
 // Even selected mode requires verification of the complete destination roster.
 if(typeof targetIds!=='string'||targetIds.length>5000)throw Error('รายการรหัสไม่ถูกต้อง');
 const ids=targetIds.trim().split(/\r?\n/).map(v=>v.trim()),sourceIds=data.rows.map(r=>String(r.cells[0]));
 if(!ids.length||ids.length>500||ids.length!==sourceIds.length||new Set(ids).size!==ids.length||new Set(sourceIds).size!==sourceIds.length||ids.some(id=>!/^\d{5}$/.test(id)||!sourceIds.includes(id)))throw Error('ต้องตรวจรหัสนักเรียนปลายทางให้ครบทั้งห้องและไม่ซ้ำ');
 if(selectedIds!==undefined&&(!selectedIds.length||new Set(selectedIds).size!==selectedIds.length||selectedIds.some(id=>!ids.includes(id))))throw Error('เลือกนักเรียนอย่างน้อยหนึ่งคนจากรายชื่อที่ตรงกัน');
 const eligible=stage==='mid'?SGS_MOCK_KEYS.slice(0,2):stage==='final'?SGS_MOCK_KEYS.slice(2):SGS_MOCK_KEYS;
 if(selectedFields!==undefined&&(!selectedFields.length||new Set(selectedFields).size!==selectedFields.length||selectedFields.some(k=>!eligible.includes(k))))throw Error('เลือกช่องคะแนนอย่างน้อยหนึ่งช่องในช่วงที่กำหนด');
 const keys=selectedFields===undefined?eligible:eligible.filter(k=>selectedFields.includes(k));
 let chosen=selectedIds===undefined?ids:ids.filter(id=>selectedIds.includes(id));
 const fields=keys.map(k=>SGS_COPY_FIELDS.find(f=>f.key===k)!);
 if(changeFilter!=='changed'&&changeFilter!=='unchanged')throw Error('ตัวกรองไม่ถูกต้อง');
 if(changeFilter==='unchanged'&&baseline===undefined)throw Error('ต้องมีข้อมูลคะแนนเดิมก่อนใช้ตัวกรอง');
 const prior=baseline===undefined?null:sgsBaseline(data,baseline);
 const byId=new Map(data.rows.map(r=>[String(r.cells[0]),r]));
 const differs=(id:string,key:SgsMockKey)=>{const f=SGS_COPY_FIELDS.find(f=>f.key===key)!;return byId.get(id)!.cells[f.index]!==prior!.get(id)![SGS_MOCK_KEYS.indexOf(key)]};
 const changedCount=prior?chosen.filter(id=>keys.some(key=>differs(id,key))).length:null;
 const unchangedCount=changedCount===null?null:chosen.length-changedCount;
 if(prior)chosen=chosen.filter(id=>keys.some(key=>differs(id,key))===(changeFilter==='changed'));
 if(!chosen.length)return {fields,rows:[] as {id:string;name:string;values:string[];changed:boolean[]|null;previous:(number|null)[]|null}[],keyed:'',changedCount,unchangedCount};
 const chosenSet=new Set(chosen),subset={...data,rows:data.rows.filter(r=>chosenSet.has(String(r.cells[0])))};
 const plans=keys.map(key=>sgsClipboardPlan(subset,chosen.join('\n'),key,true));
 const rows=plans[0].rows.map((row,i)=>({id:row.id,name:row.name,values:plans.map(plan=>plan.rows[i].value),changed:prior?keys.map(key=>differs(row.id,key)):null,previous:prior?keys.map(key=>prior.get(row.id)![SGS_MOCK_KEYS.indexOf(key)]):null}));
 return {fields,rows,keyed:rows.map(row=>[row.id,...row.values].join('\t')).join('\n'),changedCount,unchangedCount};
}

/** Portable private reference, not an SGS receipt. Exact scope and roster checked on load. */
export function sgsReferenceFile(scope:AcademicScope,data:ReturnType<typeof academicPreview>,createdAt:string){
 if(!Object.values(scope).every(safeText)||!Number.isFinite(Date.parse(createdAt)))throw Error('ข้อมูลอ้างอิงไม่ถูกต้อง');
 return JSON.stringify({schema:'gradeflow-sgs-reference-v1',scope:{course:scope.course,term:scope.term,room:scope.room,subject:scope.subject},createdAt,kind:'gradeflow-reference-only',scores:sgsScoreSnapshot(data)},null,2);
}
export function readSgsReferenceFile(scope:AcademicScope,data:ReturnType<typeof academicPreview>,raw:string){
 if(typeof raw!=='string'||raw.length>90000)throw Error('ไฟล์ข้อมูลอ้างอิงมีขนาดเกินกำหนด');
 let value;try{value=JSON.parse(raw)}catch{throw Error('ไฟล์ข้อมูลอ้างอิงไม่ถูกต้อง')}
 if(!value||value.schema!=='gradeflow-sgs-reference-v1'||value.kind!=='gradeflow-reference-only'||typeof value.createdAt!=='string'||!Number.isFinite(Date.parse(value.createdAt))||!value.scope||!['course','term','room','subject'].every(k=>value.scope[k]===scope[k as keyof AcademicScope])||typeof value.scores!=='string')throw Error('ไฟล์ไม่ตรงกับรายวิชา ห้อง หรือภาคเรียนนี้');
 sgsBaseline(data,value.scores);
 return {scores:value.scores as string,createdAt:value.createdAt as string};
}

/** Cell-level review only. Each entry is explicit; omitted cells must never be written. */
export function sgsDeltaPlan(scope:AcademicScope,data:ReturnType<typeof academicPreview>,targetIds:string,stage:SgsStandardStage,baseline:string,selectedIds?:readonly string[],selectedFields?:readonly SgsMockKey[]){
 if(!Object.values(scope).every(safeText)||typeof baseline!=='string')throw Error('ต้องมีขอบเขตและคะแนนอ้างอิงที่ตรวจทานแล้ว');
 const plan=sgsStandardPlan(data,targetIds,stage,selectedIds,selectedFields,baseline,'changed');
 const cells=plan.rows.flatMap(row=>plan.fields.flatMap((field,i)=>row.changed?.[i]?[{id:row.id,field:field.key,previous:row.previous![i],next:Number(row.values[i])}]:[]));
 const changedStudents=new Set(cells.map(c=>c.id)).size;
 return {cells,changedStudents,unchangedStudents:plan.unchangedCount??0,skippedCells:plan.rows.length*plan.fields.length-cells.length,tsv:cells.map(c=>[c.id,c.field,c.previous===null?'':String(c.previous),String(c.next)].join('\t')).join('\n'),json:JSON.stringify({schema:'gradeflow-sgs-delta-v1',kind:'reference-review-only',scope:{course:scope.course,term:scope.term,room:scope.room,subject:scope.subject},cells},null,2)};
}
