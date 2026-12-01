'use client';
import {useLayoutEffect,useRef,useState} from 'react';
import {academicPreview,ACADEMIC_HEADERS,sgsClipboardPlan,SGS_COPY_FIELDS,sgsMockRows,sgsMockFill,SGS_MOCK_KEYS,sgsNumberedSlotPlan,sgsStandardPlan,sgsScoreSnapshot,sgsReferenceFile,readSgsReferenceFile,sgsDeltaPlan,type SgsStandardStage,type SgsSlotRow,type SgsMockKey,type AcademicScope,type AcademicRow} from '../../lib/academic-bridge';
import {scoreExportXlsx} from '../../lib/score-export-xlsx';
import AssessmentReview from './assessment-review';
import {assessmentRosterKey} from '../../lib/assessment-review';
import type {RoundingPolicy} from '../../lib/score-rounding';
type Props={scope:AcademicScope;rows:AcademicRow[];bonusEnabled:boolean;bonuses:Record<string,{mid:string;final:string}>;policy:RoundingPolicy;criteria:string};
export default function AcademicBridge(props:Props){
 let data:ReturnType<typeof academicPreview>|null=null,error='';
 try{data=academicPreview(props)}catch(e){error=e instanceof Error?e.message:'ตรวจข้อมูลไม่ได้'}
 const identity=data?JSON.stringify(data.table):null;
 const [snapshot,setSnapshot]=useState({identity,version:0});
 if(snapshot.identity!==identity)setSnapshot({identity,version:snapshot.version+1});
 const [view,setView]=useState<'scores'|'assessment'|'rehearsal'>('scores');
 return data?<section className="academic-bridge-shell">
  <h3>เครื่องมือวิชาการ · ปพ.5 และ SGS</h3>
  <p className="academic-scope">{props.scope.subject} · ห้อง {props.scope.room} · ภาคเรียน {props.scope.term}</p>
  <div className="academic-bridge-nav" role="group" aria-label="เลือกเครื่องมือวิชาการ">
   {([{id:'scores',label:'คะแนนและ SGS'},{id:'assessment',label:'ผลประเมิน ปพ.5'},{id:'rehearsal',label:'ห้องทดลอง'}] as const).map(item=><button key={item.id} type="button" aria-pressed={view===item.id} onClick={()=>setView(item.id)}>{item.label}</button>)}
  </div>
  <p className="academic-note">สลับเมนูและอัปเดตคะแนนโดยคงฉบับร่างเมื่อรายชื่อเดิม · บันทึกก่อนเปลี่ยนห้อง รายชื่อ หรือออกจากหน้านี้</p>
  <div className="academic-view" hidden={view!=='scores'}>
   <Review key={snapshot.version} scope={props.scope} data={data}/>
   <SgsStandardClipboard key={'standard-'+snapshot.version} scope={props.scope} data={data}/>
   <details className="panel"><summary>ตัวเลือก SGS ขั้นสูง · คัดลอกรายช่อง</summary><SgsClipboard key={'sgs-'+snapshot.version} scope={props.scope} data={data}/></details>
  </div>
  <div className="academic-view" hidden={view!=='assessment'}>
   <AssessmentReview key={assessmentRosterKey(props.scope,data)} scope={props.scope} data={data}/>
  </div>
  <div className="academic-view" hidden={view!=='rehearsal'}>
   <p>ข้อมูลสมมติเท่านั้น · ไม่เชื่อมระบบ SGS จริง</p>
   <SgsRehearsal key={'rehearsal-'+snapshot.version}/>
   <SgsNumberedRehearsal key={'slots-'+snapshot.version}/>
  </div>
 </section>:<p role="alert">Academic Bridge: {error}</p>;
}
function Review({scope,data}:{scope:AcademicScope;data:ReturnType<typeof academicPreview>}){
 const [open,setOpen]=useState(false),[approved,setApproved]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const lock=useRef(false),revision=useRef(0);
 useLayoutEffect(()=>()=>{revision.current++},[]);
 async function download(){
  if(!open||!approved||lock.current)return;lock.current=true;setBusy(true);const id=revision.current;
  try{const bytes=await scoreExportXlsx(data.table);if(id!==revision.current)return;const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download='gradeflow-academic-review.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('ส่งออกฉบับร่างแล้ว เก็บไฟล์เป็นส่วนตัว')}
  catch{if(id===revision.current)setMessage('ส่งออกไม่ได้')}finally{lock.current=false;if(id===revision.current)setBusy(false)}
 }
 return <section className="panel"><h3>Sakura Academic Bridge · เตรียมข้อมูล SGS</h3><p>{scope.term} · {scope.subject} · {scope.room} · {scope.course}</p><p>แม่แบบ 30/20/30/20 สำหรับตรวจทานและกรอกเอง ไม่ใช่ไฟล์นำเข้า SGS ทางการ · ยังไม่ได้ตรวจรูปแบบหน้าจอ SGS จริง</p><p>พร้อมตรวจทาน {data.ready}/{data.rows.length} คน · คะแนนที่ยังไม่ครบหรือข้อมูลผิดปกติจะไม่สร้างเกรดจำลอง</p><button type="button" disabled={busy} onClick={()=>{setOpen(v=>!v);setApproved(false);setMessage('')}}>{open?'ปิดตัวอย่าง':'ตรวจตัวอย่างส่งออก'}</button>
 {open&&<><div className="score-table-scroll" style={{maxHeight:360,overflow:'auto'}}><table className="sakura-score-table"><thead><tr>{ACADEMIC_HEADERS.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{data.rows.map(r=><tr key={String(r.cells[0])}>{r.cells.map((v,i)=><td key={i}>{v===null?'—':typeof v==='number'?v.toLocaleString('th-TH',{maximumFractionDigits:8}):v}</td>)}</tr>)}</tbody></table></div><p>แสดงคะแนนเสริมที่ใช้จริงแยกจากคะแนนเก็บและสอบ ไม่จัดสรรส่วนต่างการปัดลงหมวดใดโดยอัตโนมัติ หาก SGS มีเพียงสี่ช่อง ต้องตรวจเกณฑ์และวิธีกรอกก่อน · ไฟล์เก็บรหัสเป็นข้อความเพื่อรักษาเลขศูนย์นำหน้า · ช่องคะแนนไม่ครบเว้นว่าง ไม่ใช่ 0</p><label><input type="checkbox" checked={approved} disabled={busy} onChange={e=>setApproved(e.target.checked)}/> ตรวจรายชื่อ ขอบเขต และคะแนนแล้ว ยืนยันดาวน์โหลดฉบับร่างเท่านั้น</label><button type="button" disabled={!approved||busy} onClick={()=>void download()}>ดาวน์โหลด XLSX ฉบับตรวจทาน</button></>}<p role="status">{message}</p></section>
}

function SgsClipboard({scope,data}:{scope:AcademicScope;data:ReturnType<typeof academicPreview>}){
 const [ids,setIds]=useState(''),[field,setField]=useState(''),[reviewed,setReviewed]=useState(false),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const revision=useRef(0);useLayoutEffect(()=>()=>{revision.current++},[]);
 let plan:ReturnType<typeof sgsClipboardPlan>|null=null,error='';
 if(ids.trim()&&field){try{plan=sgsClipboardPlan(data,ids,field)}catch(e){error=e instanceof Error?e.message:'ตรวจข้อมูลไม่ได้'}}
 async function copy(keyed:boolean){
  if(!plan||!reviewed||busy)return;const rev=revision.current;setBusy(true);setMessage('');
  try{await navigator.clipboard.writeText(keyed?plan.keyed:plan.values);if(rev===revision.current)setMessage('คัดลอกแล้ว · ตรวจสอบอีกครั้งก่อนวางหรือบันทึกใน SGS')}
  catch{if(rev===revision.current)setMessage('คัดลอกไม่ได้ · เลือกข้อความจากช่องตัวอย่างแทน')}
  finally{if(rev===revision.current)setBusy(false)}
 }
 return <details className="panel"><summary>Sakura SGS Auto Fill · เตรียมคัดลอกคะแนน (ทดลอง)</summary>
 <p>{scope.term} · {scope.subject} · {scope.room} · {scope.course}</p>
 <p>ยังไม่เชื่อม SGS โดยตรง และยังไม่ยืนยันว่า SGS รองรับการวางหลายแถว ให้ตรวจหน้าจอจริงก่อนใช้งาน ไม่เปิดเว็บ ไม่ขอรหัสผ่าน ไม่ส่งข้อมูลอัตโนมัติ</p>
 <label>รหัสนักเรียนจากหน้าปลายทางตามลำดับที่แสดง (5 หลัก หนึ่งรหัสต่อบรรทัด ครบทั้งห้อง)
 <textarea rows={5} value={ids} disabled={busy} onChange={e=>{setIds(e.target.value);setReviewed(false);setMessage('')}} maxLength={5000} placeholder={'00001\n00002'}/></label>
 <label>ช่องคะแนนที่จะคัดลอก (ตามโครงสร้าง GradeFlow)
 <select value={field} disabled={busy} onChange={e=>{setField(e.target.value);setReviewed(false);setMessage('')}}><option value="">เลือกช่องคะแนน</option>{SGS_COPY_FIELDS.map(f=><option key={f.key} value={f.key}>{f.label}</option>)}</select></label>
 <p>คะแนน 4 หมวดเป็นคะแนนต้นทาง ไม่รวมคะแนนเสริมและส่วนต่างการปัด · คะแนนรวมกลาง/ปลายหลังเสริมและคะแนนรวมหลังปัดแยกไว้ ไม่ควรนำไปวางในช่องคะแนนสอบ</p>
 {error&&<p role="alert">{error}</p>}
 {plan&&<><p>จับคู่ครบ {plan.rows.length} คน · {plan.field.label}</p><div className="score-table-scroll" style={{maxHeight:320,overflow:'auto'}}><table className="sakura-score-table"><thead><tr><th>ลำดับปลายทาง</th><th>รหัส</th><th>ชื่อ</th><th>คะแนน</th></tr></thead><tbody>{plan.rows.map((r,i)=><tr key={r.id}><td>{i+1}</td><td>{r.id}</td><td>{r.name}</td><td>{r.value}</td></tr>)}</tbody></table></div>
 <label><input type="checkbox" checked={reviewed} disabled={busy} onChange={e=>{setReviewed(e.target.checked);setMessage('')}}/> ตรวจสอบรายวิชา ห้อง ภาคเรียน ลำดับรหัสทุกคน ช่องคะแนน และรูปแบบทศนิยมของปลายทางแล้ว</label>
 {reviewed&&<><div className="filters"><button type="button" disabled={busy} onClick={()=>void copy(false)}>คัดลอกคะแนน 1 คอลัมน์</button><button type="button" disabled={busy} onClick={()=>void copy(true)}>คัดลอกรหัส + คะแนน (TSV)</button></div><label>ตัวอย่างคะแนน 1 คอลัมน์ (ใช้เฉพาะเมื่อปลายทางรองรับการวางหลายแถว)<textarea readOnly rows={4} value={plan.values}/></label></>}
 </>}<p role="status">{message}</p></details>
}

function SgsRehearsal(){
 const [rows,setRows]=useState(()=>sgsMockRows()),[fields,setFields]=useState<SgsMockKey[]>([...SGS_MOCK_KEYS]),[confirmed,setConfirmed]=useState(false),[message,setMessage]=useState(''),[failed,setFailed]=useState(false);
 function reset(scenario:Parameters<typeof sgsMockRows>[0]){setRows(sgsMockRows(scenario));setConfirmed(false);setMessage('');setFailed(false)}
 function fill(){if(!confirmed||!fields.length)return;try{const result=sgsMockFill(rows,fields);setRows(result.rows);setMessage('กรอกจำลอง '+result.filled+' ช่อง · ตรงเดิม '+result.unchanged+' ช่อง');setFailed(false)}catch(e){setMessage(e instanceof Error?e.message:'ทดสอบไม่สำเร็จ');setFailed(true)}finally{setConfirmed(false)}}
 return <details className="panel"><summary>Sakura SGS Assistant · ห้องทดลอง Auto Fill</summary><p>ใช้ข้อมูลสมมติ 3 คนเท่านั้น · ไม่ใช่หน้าจอ SGS จริง · ไม่มีการส่งข้อมูลออกหรือบันทึกคะแนนจริง</p>
 <div className="filters"><button type="button" onClick={()=>reset('normal')}>เริ่มใหม่ · สลับลำดับรหัส</button><button type="button" onClick={()=>reset('conflict')}>ทดสอบคะแนนเดิมไม่ตรง</button><button type="button" onClick={()=>reset('duplicate')}>ทดสอบรหัสซ้ำ</button><button type="button" onClick={()=>reset('missing')}>ทดสอบรายชื่อไม่ครบ</button></div>
 <fieldset><legend>เลือกหมวดคะแนนจำลอง</legend>{SGS_MOCK_KEYS.map(k=><label key={k}><input type="checkbox" checked={fields.includes(k)} onChange={e=>{setFields(old=>e.target.checked?[...old,k]:old.filter(x=>x!==k));setConfirmed(false);setMessage('');setFailed(false)}}/>{SGS_COPY_FIELDS.find(f=>f.key===k)?.label}</label>)}</fieldset>
 <div className="score-table-scroll" style={{overflow:'auto'}}><table className="sakura-score-table"><thead><tr><th>รหัสจำลอง</th>{SGS_MOCK_KEYS.map(k=><th key={k}>{SGS_COPY_FIELDS.find(f=>f.key===k)?.label}</th>)}</tr></thead><tbody>{rows.map((row,i)=><tr key={row.id+'-'+i}><td>{row.id}</td>{SGS_MOCK_KEYS.map(k=><td key={k}>{row.values[k]===''?'—':row.values[k]}</td>)}</tr>)}</tbody></table></div>
 <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> ยืนยันว่าต้องการทดลองกรอกเฉพาะข้อมูลสมมติ</label><button type="button" disabled={!confirmed||!fields.length} onClick={fill}>ทดลอง Auto Fill</button><p role={failed?'alert':'status'}>{message}</p><p>เครื่องหมาย — คือช่องว่าง ไม่ใช่ 0 · หากพบคะแนนเดิมไม่ตรง รหัสซ้ำ หรือรายชื่อไม่ครบ จะไม่แก้ไขช่องใด</p></details>
}

const DEMO_SLOTS=Array.from({length:9},(_,i)=>({number:i+1,max:i<3?10:0}));
const DEMO_ASSIGNMENTS=[{id:'a',label:'งานจำลอง A',max:10,scores:{'00001':8,'00002':0}},{id:'b',label:'งานจำลอง B',max:10,scores:{'00001':null,'00002':6}},{id:'c',label:'งานจำลอง C',max:10,scores:{'00001':9,'00002':10}},{id:'d',label:'งานจำลอง D',max:20,scores:{'00001':18,'00002':15}}];
function SgsNumberedRehearsal(){
 const blank=()=>['00002','00001'].map(id=>({id,values:Object.fromEntries(DEMO_SLOTS.map(s=>[s.number,'']))}));
 const [target,setTarget]=useState<SgsSlotRow[]>(blank),[mapping,setMapping]=useState<Record<number,string>>({}),[approved,setApproved]=useState(false),[message,setMessage]=useState(''),[failed,setFailed]=useState(false);
 let plan:ReturnType<typeof sgsNumberedSlotPlan>|null=null,error='';
 if(Object.values(mapping).some(Boolean)){try{plan=sgsNumberedSlotPlan({sourceIds:['00001','00002'],assignments:DEMO_ASSIGNMENTS,slots:DEMO_SLOTS,mapping:Object.entries(mapping).filter(([,id])=>id).map(([slot,assignmentId])=>({slot:Number(slot),assignmentId})),target})}catch(e){error=e instanceof Error?e.message:'ตรวจสอบไม่ได้'}}
 function reset(conflict=false){const rows=blank();if(conflict)rows[0].values[1]='5';setTarget(rows);setApproved(false);setMessage('');setFailed(false)}
 function fill(){if(!plan||!approved)return;setTarget(plan.rows);setMessage('กรอกจำลอง '+plan.filled+' ช่อง · ตรงเดิม '+plan.unchanged+' · ยังไม่มีคะแนน '+plan.missing);setFailed(false);setApproved(false)}
 return <details className="panel"><summary>SGS · ทดลองจับคู่งานกับช่อง 1–9</summary><p>ข้อมูลสมมติเท่านั้น · คะแนนเต็มในภาพตัวอย่าง 10/10/10 และช่องอื่น 0 · ไม่แบ่งคะแนนรวมลงงานโดยเดา</p>
 <div className="filters">{DEMO_SLOTS.map(s=><label key={s.number}>ช่อง {s.number} / {s.max}<select disabled={!s.max} value={mapping[s.number]||''} onChange={e=>{setMapping(old=>({...old,[s.number]:e.target.value}));setApproved(false);setMessage('');setFailed(false)}}><option value="">{s.max?'ไม่เลือก':'ปิดใช้งาน'}</option>{DEMO_ASSIGNMENTS.map(a=><option key={a.id} value={a.id}>{a.label} / {a.max}</option>)}</select></label>)}</div>
 <div className="score-table-scroll" style={{overflow:'auto'}}><table className="sakura-score-table"><thead><tr><th>รหัสจำลอง</th>{DEMO_SLOTS.map(s=><th key={s.number}>{s.number} / {s.max}</th>)}</tr></thead><tbody>{target.map(r=><tr key={r.id}><td>{r.id}</td>{DEMO_SLOTS.map(s=><td key={s.number}>{r.values[s.number]||'—'}</td>)}</tr>)}</tbody></table></div>
 <div className="filters"><button type="button" onClick={()=>reset()}>ล้างหน้าจอจำลอง</button><button type="button" onClick={()=>reset(true)}>จำลองคะแนนเดิมไม่ตรง</button></div>{error&&<p role="alert">{error}</p>}
 {plan&&<p>ตรวจทานแผน: กรอกใหม่ {plan.filled} · ตรงเดิม {plan.unchanged} · ยังไม่มีคะแนน {plan.missing} (ไม่กรอกแทนด้วย 0)</p>}
 <label><input type="checkbox" checked={approved} disabled={!plan} onChange={e=>setApproved(e.target.checked)}/> ตรวจทานการจับคู่และคะแนนเต็มแล้ว</label><button type="button" disabled={!plan||!approved} onClick={fill}>ทดลองกรอกช่องที่เลือก</button><p role={failed?'alert':'status'}>{message}</p></details>
}

function SgsStandardClipboard({scope,data}:{scope:AcademicScope;data:ReturnType<typeof academicPreview>}){
 const [ids,setIds]=useState(''),[stage,setStage]=useState<SgsStandardStage>('all'),[reviewed,setReviewed]=useState(false),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const [selectedOnly,setSelectedOnly]=useState(false),[selected,setSelected]=useState<string[]>([]),[search,setSearch]=useState('');
 const [fields,setFields]=useState<SgsMockKey[]>([...SGS_MOCK_KEYS]),[filter,setFilter]=useState<'all'|'changed'|'unchanged'>('all'),[baseline,setBaseline]=useState(''),[baselineConfirmed,setBaselineConfirmed]=useState(false);
 const eligible=stage==='mid'?SGS_MOCK_KEYS.slice(0,2):stage==='final'?SGS_MOCK_KEYS.slice(2):SGS_MOCK_KEYS;
 function resetReview(){setReviewed(false);setMessage('')}
 function changeStage(next:SgsStandardStage){setStage(next);setFields(next==='mid'?[...SGS_MOCK_KEYS.slice(0,2)]:next==='final'?[...SGS_MOCK_KEYS.slice(2)]:[...SGS_MOCK_KEYS]);resetReview()}

 const visible=data.rows.filter(r=>(String(r.cells[0])+' '+String(r.cells[1])).toLowerCase().includes(search.trim().toLowerCase()));
 function changeSelected(next:string[]){setSelected(next);setReviewed(false);setMessage('')}
 const [referenceDate,setReferenceDate]=useState('');
 const revision=useRef(0);useLayoutEffect(()=>()=>{revision.current++},[]);
 let plan:ReturnType<typeof sgsStandardPlan>|null=null,error='';
 if(ids.trim()){try{if(filter!=='all'&&!baselineConfirmed)throw Error('ยืนยันข้อมูลคะแนนเดิมก่อนใช้ตัวกรอง');plan=sgsStandardPlan(data,ids,stage,selectedOnly?selected:undefined,fields,filter==='all'?undefined:baseline,filter==='unchanged'?'unchanged':'changed')}catch(e){error=e instanceof Error?e.message:'ตรวจสอบไม่ได้'}}
 let delta:ReturnType<typeof sgsDeltaPlan>|null=null;
 if(plan&&filter==='changed'&&baselineConfirmed){try{delta=sgsDeltaPlan(scope,data,ids,stage,baseline,selectedOnly?selected:undefined,fields)}catch(e){error=e instanceof Error?e.message:'ตรวจสอบรายการเปลี่ยนแปลงไม่ได้'}}
 function downloadDelta(){
  if(busy||!reviewed||!delta?.cells.length)return;
  try{const url=URL.createObjectURL(new Blob([delta.json],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='gradeflow-sgs-delta-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('สร้างรายการช่องที่เปลี่ยนแล้ว · สำหรับตรวจทานเท่านั้น ไม่ใช่ผลบันทึก SGS')}
  catch(e){setMessage(e instanceof Error?e.message:'สร้างรายการไม่ได้')}
 }
 function downloadReference(){
  if(busy)return;
  try{const raw=sgsReferenceFile(scope,data,new Date().toISOString());const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='gradeflow-sgs-reference.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setMessage('สร้างไฟล์คะแนนอ้างอิงแล้ว · เก็บไว้ในพื้นที่ส่วนตัว')}
  catch(e){setMessage(e instanceof Error?e.message:'สร้างไฟล์ไม่ได้')}
 }
 async function loadReference(file:File){
  if(busy)return;const rev=revision.current;setBusy(true);resetReview();setBaseline('');setBaselineConfirmed(false);setReferenceDate('');
  try{if(file.size>90000)throw Error('ไฟล์ข้อมูลอ้างอิงมีขนาดเกินกำหนด');const loaded=readSgsReferenceFile(scope,data,await file.text());if(rev!==revision.current)return;setBaseline(loaded.scores);setReferenceDate(loaded.createdAt);setBaselineConfirmed(true);setFilter('changed');setMessage('โหลดคะแนนอ้างอิงตรงรายวิชาแล้ว · ไม่ใช่หลักฐานว่า SGS บันทึกสำเร็จ')}
  catch(e){if(rev===revision.current)setMessage(e instanceof Error?e.message:'โหลดไฟล์ไม่ได้')}
  finally{if(rev===revision.current)setBusy(false)}
 }
 async function saveSnapshot(){
  if(busy)return;const rev=revision.current;setBusy(true);setMessage('');
  try{const snapshot=sgsScoreSnapshot(data);await navigator.clipboard.writeText(snapshot);if(rev===revision.current)setMessage('คัดลอกคะแนนปัจจุบันแล้ว · เก็บไว้เปรียบเทียบครั้งถัดไป ไม่ใช่หลักฐานการบันทึก SGS')}
  catch(e){if(rev===revision.current)setMessage(e instanceof Error?e.message:'คัดลอกข้อมูลอ้างอิงไม่ได้')}
  finally{if(rev===revision.current)setBusy(false)}
 }
 async function copy(){
  if(!plan||!plan.rows.length||!reviewed||busy)return;const rev=revision.current;setBusy(true);setMessage('');
  try{await navigator.clipboard.writeText(plan.keyed);if(rev===revision.current)setMessage('คัดลอกข้อมูลรหัสและคะแนนแล้ว · ตรวจทานก่อนนำไปใช้')}
  catch{if(rev===revision.current)setMessage('คัดลอกไม่ได้ · เลือกข้อความตัวอย่างแทน')}
  finally{if(rev===revision.current)setBusy(false)}
 }
 return <section className="panel sgs-studio"><div className="sgs-studio-heading"><h3>SGS Assistant</h3><small>30 / 20 / 30 / 20</small></div><p>{scope.term} · {scope.subject} · {scope.room}</p><p>คะแนนต้นทาง 4 หมวด · เตรียมกลางภาคหรือปลายภาคแยกได้ · ยังไม่เชื่อม SGS จริง</p>
 <label>ช่วงคะแนน<select value={stage} disabled={busy} onChange={e=>changeStage(e.target.value as SgsStandardStage)}><option value="all">ตลอดภาคเรียน 30–20–30–20</option><option value="mid">ก่อนกลางภาค 30 + สอบกลางภาค 20</option><option value="final">หลังกลางภาค 30 + สอบปลายภาค 20</option></select></label>
 <fieldset disabled={busy} className="sgs-field-picker"><legend>เลือกช่องคะแนนที่จะกรอก</legend><div className="filters">{eligible.map(k=><label key={k}><input type="checkbox" checked={fields.includes(k)} onChange={e=>{setFields(old=>e.target.checked?[...old,k]:old.filter(x=>x!==k));resetReview()}}/>{SGS_COPY_FIELDS.find(f=>f.key===k)?.label}</label>)}</div><small>คัดลอกเฉพาะช่องที่เลือก ตามลำดับมาตรฐาน 30–20–30–20</small></fieldset>
 <details className="assessment-fold" open={filter!=='all'||undefined}><summary>คะแนนอ้างอิงและตัวกรอง · {filter==='all'?'ทั้งหมด':filter==='changed'?'อัปเดต':'ไม่เปลี่ยนแปลง'}</summary><fieldset disabled={busy}><legend>ตัวกรองคะแนน</legend><label>สถานะคะแนน<select value={filter} onChange={e=>{setFilter(e.target.value as 'all'|'changed'|'unchanged');resetReview()}}><option value="all">นักเรียนทั้งหมด</option><option value="changed">คะแนนอัปเดต</option><option value="unchanged">คะแนนไม่เปลี่ยนแปลง</option></select></label><button type="button" onClick={()=>void saveSnapshot()}>คัดลอกคะแนนปัจจุบันเก็บเป็นข้อมูลอ้างอิง (TSV)</button><div className="filters"><button type="button" onClick={downloadReference}>บันทึกไฟล์คะแนนอ้างอิง</button><label>โหลดไฟล์คะแนนอ้างอิง (.json)<input type="file" accept=".json,application/json" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void loadReference(file)}}/></label></div>{referenceDate&&<p>ข้อมูลอ้างอิงวันที่ {new Date(referenceDate).toLocaleString('th-TH',{timeZone:'Asia/Bangkok'})}</p>}<small>ไฟล์มีรหัสและคะแนนนักเรียน ควรเก็บเป็นส่วนตัว · ไม่ได้จัดเก็บบนเซิร์ฟเวอร์หรือยืนยันการ Sync SGS</small>
 {filter!=='all'&&<><label>วางคะแนนเดิมครบทั้งห้อง (TSV: รหัส + เก็บก่อน + กลางภาค + เก็บหลัง + ปลายภาค ไม่มีหัวตาราง)<textarea rows={4} maxLength={40000} value={baseline} onChange={e=>{setBaseline(e.target.value);setBaselineConfirmed(false);setReferenceDate('');resetReview()}} placeholder={'00001\t28\t18\t20\t13.5'}/></label><label><input type="checkbox" checked={baselineConfirmed} onChange={e=>{setBaselineConfirmed(e.target.checked);resetReview()}}/>ยืนยันว่าข้อมูลเดิมเป็นห้อง วิชา ภาคเรียน และลำดับช่องเดียวกัน</label><small>นำข้อมูลอ้างอิงที่เคยคัดลอกมาวางได้ · เปรียบเทียบเฉพาะช่องที่เลือก · ช่องเดิมว่างไม่เท่ากับ 0 · ไม่ใช่สถานะการบันทึกจริงใน SGS · ข้อมูลเดิมเก็บในหน้านี้ชั่วคราว</small></>}
 </fieldset></details>
 <label>รหัสนักเรียนปลายทางครบทั้งห้อง (5 หลัก หนึ่งรหัสต่อบรรทัด)<textarea rows={4} maxLength={5000} value={ids} disabled={busy} onChange={e=>{setIds(e.target.value);setReviewed(false);setMessage('')}} placeholder={'00001\n00002'}/></label>
 <fieldset disabled={busy} className="sgs-student-picker"><legend>นักเรียนที่จะเตรียมคะแนน</legend><div className="filters"><label><input type="radio" checked={!selectedOnly} onChange={()=>{setSelectedOnly(false);changeSelected([])}}/>ทั้งห้อง</label><label><input type="radio" checked={selectedOnly} onChange={()=>{setSelectedOnly(true);changeSelected([])}}/>เฉพาะนักเรียนที่เลือก</label></div>
 {selectedOnly&&<><label>ค้นหาชื่อหรือรหัส<input value={search} onChange={e=>setSearch(e.target.value)}/></label><p>เลือกแล้ว {selected.length}/{data.rows.length} คน</p><div className="filters"><button type="button" onClick={()=>changeSelected([...new Set([...selected,...visible.map(r=>String(r.cells[0]))])])}>เลือกทั้งหมดที่แสดง</button><button type="button" onClick={()=>changeSelected([])}>ล้างการเลือก</button></div><div style={{maxHeight:220,overflow:'auto'}}>{visible.map(r=>{const id=String(r.cells[0]);return <div key={id}><label><input type="checkbox" checked={selected.includes(id)} onChange={e=>changeSelected(e.target.checked?[...selected,id]:selected.filter(x=>x!==id))}/>{id} · {String(r.cells[1])}</label></div>})}</div><small>ยังต้องตรวจรหัสปลายทางครบทั้งห้อง · ข้อมูลที่คัดลอกมีรหัสกำกับทุกแถว ไม่ใช้การวางต่อเนื่องแบบข้ามคน</small></>}
 </fieldset>
 <p>ไม่กระจายคะแนนเสริมหรือผลปัดลง 4 หมวดโดยอัตโนมัติ · ต้องตรวจเกณฑ์และชนิดช่องของ SGS ก่อนใช้งาน</p>
 {error&&<p role="alert">{error}</p>}
 {plan&&plan.changedCount!==null&&<p>คะแนนอัปเดต {plan.changedCount} คน · ไม่เปลี่ยนแปลง {plan.unchangedCount} คน (ในกลุ่มที่เลือก)</p>}{plan&&!plan.rows.length&&<p role="status">ไม่พบนักเรียนตรงตัวกรองในช่องที่เลือก</p>}{plan&&plan.rows.length>0&&<><p>เตรียมคะแนน {plan.rows.length}/{data.rows.length} คน · {plan.rows.length*plan.fields.length} ช่อง</p><div className="score-table-scroll" style={{overflow:'auto',maxHeight:320}}><table className="sakura-score-table"><thead><tr><th style={{whiteSpace:'nowrap'}}>รหัส</th><th>ชื่อ</th>{plan.fields.map(f=><th key={f.key}>{f.label}</th>)}</tr></thead><tbody>{plan.rows.map(row=><tr key={row.id}><td style={{whiteSpace:'nowrap'}}>{row.id}</td><td>{row.name}</td>{row.values.map((v,i)=><td key={plan.fields[i].key}>{row.changed?.[i]?<><small>เดิม {row.previous?.[i]??'—'}</small><br/><strong>ใหม่ {v}</strong></>:v}</td>)}</tr>)}</tbody></table></div>
 <label><input type="checkbox" checked={reviewed} disabled={busy} onChange={e=>{setReviewed(e.target.checked);setMessage('')}}/> ตรวจสอบรายวิชา ภาคเรียน ห้อง รหัสนักเรียน และช่องคะแนนแล้ว</label>
 {delta&&<><h4>Smart Delta · เฉพาะช่องที่เปลี่ยน</h4><p>เปลี่ยนจริง {delta.cells.length} ช่อง · {delta.changedStudents} คน · ช่องเดิมที่ไม่ต้องกรอกซ้ำในกลุ่มนี้ {delta.skippedCells}</p><div className="score-table-scroll" style={{overflow:'auto',maxHeight:240}}><table className="sakura-score-table"><thead><tr><th>รหัส</th><th>ช่องคะแนน</th><th>เดิม</th><th>ใหม่</th></tr></thead><tbody>{delta.cells.map(cell=><tr key={cell.id+'-'+cell.field}><td>{cell.id}</td><td>{SGS_COPY_FIELDS.find(f=>f.key===cell.field)?.label}</td><td>{cell.previous??'—'}</td><td><strong>{cell.next}</strong></td></tr>)}</tbody></table></div><p>รายการนี้เปรียบเทียบกับคะแนนอ้างอิง ไม่ใช่คะแนนบน SGS จริง · ต้องตรวจค่าปลายทางอีกครั้งก่อนกรอก</p>{reviewed&&<button type="button" disabled={busy||!delta.cells.length} onClick={downloadDelta}>ดาวน์โหลดรายการเฉพาะช่องที่เปลี่ยน (.json)</button>}</>}
 {reviewed&&<><button type="button" disabled={busy} onClick={()=>void copy()}>คัดลอกรหัสและคะแนนช่วงที่เลือก (TSV)</button><label>ข้อมูลสำหรับตรวจทานหรือวางในโปรแกรมที่รองรับ TSV<textarea readOnly rows={4} value={plan.keyed}/></label></>}
 </>}<p role="status">{message}</p></section>
}
