export const FIELDS=Object.freeze({beforeMid:30,midExam:20,afterMid:30,finalExam:20});
export const SCOPE=Object.freeze({course:'synthetic-demo',term:'DEMO',room:'DEMO',subject:'DEMO'});
export const IDS=Object.freeze(['00003','00002','00001']);
export function mockRows(){return IDS.map(id=>({id,values:{beforeMid:null,midExam:id==='00001'?15:null,afterMid:null,finalExam:null}}))}
const valid=(v,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max&&/^\d+(?:\.\d{1,8})?$/.test(String(v));
export function demoPacket(){return {schema:'gradeflow-sgs-delta-v1',kind:'reference-review-only',scope:{...SCOPE},cells:[{id:'00003',field:'beforeMid',previous:null,next:28},{id:'00002',field:'midExam',previous:null,next:0},{id:'00001',field:'midExam',previous:15,next:18}]}}
export function parsePacket(raw){
 if(typeof raw!=='string'||raw.length>25000)throw Error('ไฟล์ใหญ่เกินกำหนด');
 let p;try{p=JSON.parse(raw)}catch{throw Error('ไฟล์ JSON ไม่ถูกต้อง')}
 if(!p||p.schema!=='gradeflow-sgs-delta-v1'||p.kind!=='reference-review-only'||!p.scope||!Object.keys(SCOPE).every(k=>p.scope[k]===SCOPE[k]))throw Error('รับเฉพาะข้อมูลจำลอง DEMO เท่านั้น ไม่ใช้ข้อมูลนักเรียนจริง');
 if(!Array.isArray(p.cells)||!p.cells.length||p.cells.length>12)throw Error('รายการช่องไม่ถูกต้อง');
 const seen=new Set();
 return p.cells.map(c=>{
  if(!c||!IDS.includes(c.id)||!Object.hasOwn(FIELDS,c.field)||!valid(c.next,FIELDS[c.field])||!(c.previous===null||valid(c.previous,FIELDS[c.field]))||c.previous===c.next)throw Error('ข้อมูลช่องคะแนนไม่ถูกต้อง');
  const key=c.id+'-'+c.field;if(seen.has(key))throw Error('ช่องคะแนนซ้ำ');seen.add(key);
  return {id:c.id,field:c.field,previous:c.previous,next:c.next};
 });
}
export function rehearse(raw,rows,selectedKeys){
 const cells=parsePacket(raw);
 if(!Array.isArray(rows)||rows.length!==IDS.length||new Set(rows.map(r=>r.id)).size!==IDS.length||rows.some(r=>!IDS.includes(r.id)||!r.values))throw Error('รายชื่อจำลองไม่ตรง');
 const byId=new Map(rows.map(r=>[r.id,r]));
 const allKeys=cells.map(c=>c.id+'-'+c.field);
 if(!Array.isArray(selectedKeys)||!selectedKeys.length||new Set(selectedKeys).size!==selectedKeys.length||selectedKeys.some(k=>!allKeys.includes(k)))throw Error('เลือกช่องคะแนนให้ถูกต้อง');
 const selected=cells.filter(c=>selectedKeys.includes(c.id+'-'+c.field));
 const actions=selected.map(c=>{
  const value=byId.get(c.id).values[c.field];
  if(value===c.next)return {...c,status:'already'};
  if(value!==c.previous)throw Error('คะแนนปลายทางไม่ตรงกับค่าเดิม · ไม่แก้ไขช่องใด');
  return {...c,status:'ready'};
 });
 const nextRows=rows.map(r=>({id:r.id,values:{...r.values}}));
 const nextById=new Map(nextRows.map(r=>[r.id,r]));
 for(const c of actions)if(c.status==='ready')nextById.get(c.id).values[c.field]=c.next;
 return {rows:nextRows,actions,filled:actions.filter(c=>c.status==='ready').length,already:actions.filter(c=>c.status==='already').length};
}
