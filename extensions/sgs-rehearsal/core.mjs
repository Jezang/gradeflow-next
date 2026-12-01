export const FIELDS=Object.freeze({beforeMid:30,midExam:20,afterMid:30,finalExam:20});
export const ASSESS_FIELDS=Object.freeze({character2:3,character4:3,character5:3,reading2:3,reading4:3,reading5:3});
export const SCOPE=Object.freeze({course:'synthetic-demo',term:'DEMO',room:'DEMO',subject:'DEMO'});
export const IDS=Object.freeze(['00003','00002','00001']);
export function mockRows(mode='score'){return IDS.map(id=>({id,values:mode==='assessment'?{character2:null,character4:null,character5:null,reading2:id==='00001'?1:null,reading4:null,reading5:null,character1:3,reading1:2}:{beforeMid:null,midExam:id==='00001'?15:null,afterMid:null,finalExam:null}}))}
const valid=(v,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max&&/^\d+(?:\.\d{1,8})?$/.test(String(v));
export function demoPacket(){return {schema:'gradeflow-sgs-delta-v1',kind:'reference-review-only',scope:{...SCOPE},cells:[{id:'00003',field:'beforeMid',previous:null,next:28},{id:'00002',field:'midExam',previous:null,next:0},{id:'00001',field:'midExam',previous:15,next:18}]}}
export function assessmentPacket(){return {schema:'gradeflow-sgs-assessment-demo-v1',kind:'reference-review-only',scope:{...SCOPE},cells:[{id:'00003',field:'character2',previous:null,next:3},{id:'00003',field:'character4',previous:null,next:2},{id:'00002',field:'character5',previous:null,next:0},{id:'00001',field:'reading2',previous:1,next:3},{id:'00002',field:'reading4',previous:null,next:2},{id:'00001',field:'reading5',previous:null,next:3}]}}
export function parsePacket(raw,mode='score'){
 if(typeof raw!=='string'||raw.length>25000)throw Error('ไฟล์ใหญ่เกินกำหนด');
 let p;try{p=JSON.parse(raw)}catch{throw Error('ไฟล์ JSON ไม่ถูกต้อง')}
 if(mode!=='score'&&mode!=='assessment')throw Error('โหมดไม่ถูกต้อง');
 const assessment=mode==='assessment',fields=assessment?ASSESS_FIELDS:FIELDS;
 const level=(v,max)=>valid(v,max)&&(!assessment||Number.isInteger(v));
 if(!p||p.schema!==(assessment?'gradeflow-sgs-assessment-demo-v1':'gradeflow-sgs-delta-v1')||p.kind!=='reference-review-only'||!p.scope||!Object.keys(SCOPE).every(k=>p.scope[k]===SCOPE[k]))throw Error('รับเฉพาะข้อมูลจำลอง DEMO เท่านั้น ไม่ใช้ข้อมูลนักเรียนจริง');
 if(!Array.isArray(p.cells)||!p.cells.length||p.cells.length>IDS.length*Object.keys(fields).length)throw Error('รายการช่องไม่ถูกต้อง');
 const seen=new Set();
 return p.cells.map(c=>{
  if(!c||!IDS.includes(c.id)||!Object.hasOwn(fields,c.field)||!level(c.next,fields[c.field])||!(c.previous===null||level(c.previous,fields[c.field]))||c.previous===c.next)throw Error('ข้อมูลช่องคะแนนไม่ถูกต้อง');
  const key=c.id+'-'+c.field;if(seen.has(key))throw Error('ช่องคะแนนซ้ำ');seen.add(key);
  return {id:c.id,field:c.field,previous:c.previous,next:c.next};
 });
}
export function rehearse(raw,rows,selectedKeys,mode='score'){
 const cells=parsePacket(raw,mode);
 if(!Array.isArray(rows)||rows.length!==IDS.length||new Set(rows.map(r=>r.id)).size!==IDS.length||rows.some(r=>!IDS.includes(r.id)||!r.values))throw Error('รายชื่อจำลองไม่ตรง');
 const byId=new Map(rows.map(r=>[r.id,r]));
 const allKeys=cells.map(c=>c.id+'-'+c.field);
 if(!Array.isArray(selectedKeys)||!selectedKeys.length||new Set(selectedKeys).size!==selectedKeys.length||selectedKeys.some(k=>!allKeys.includes(k)))throw Error('เลือกช่องคะแนนให้ถูกต้อง');
 const selected=cells.filter(c=>selectedKeys.includes(c.id+'-'+c.field));
 const actions=selected.map(c=>{
  const values=byId.get(c.id).values;
  if(!Object.hasOwn(values,c.field))throw Error('ไม่พบช่องปลายทางจำลอง');
  const value=values[c.field];
  if(value===c.next)return {...c,status:'already'};
  if(value!==c.previous)throw Error('คะแนนปลายทางไม่ตรงกับค่าเดิม · ไม่แก้ไขช่องใด');
  return {...c,status:'ready'};
 });
 const nextRows=rows.map(r=>({id:r.id,values:{...r.values}}));
 const nextById=new Map(nextRows.map(r=>[r.id,r]));
 for(const c of actions)if(c.status==='ready')nextById.get(c.id).values[c.field]=c.next;
 return {rows:nextRows,actions,filled:actions.filter(c=>c.status==='ready').length,already:actions.filter(c=>c.status==='already').length};
}
