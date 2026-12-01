import {FIELDS,mockRows,demoPacket,parsePacket,rehearse} from './core.mjs';
const el=id=>document.getElementById(id);
const labels={beforeMid:'เก็บก่อนกลางภาค',midExam:'สอบกลางภาค',afterMid:'เก็บหลังกลางภาค',finalExam:'สอบปลายภาค'};
let rows=mockRows(),raw='',cells=[],generation=0;
const status=message=>{el('status').textContent=message};
function keys(){return [...el('choices').querySelectorAll('input:checked')].map(input=>input.value)}
function sync(){el('apply').disabled=!raw||!keys().length||!el('confirm').checked}
function renderGrid(){
 el('grid').replaceChildren(...rows.map(row=>{const tr=document.createElement('tr');for(const value of [row.id,...Object.keys(FIELDS).map(k=>row.values[k]??'—')]){const td=document.createElement('td');td.textContent=String(value);tr.append(td)}return tr}));
}
function renderChoices(){
 el('confirm').checked=false;
 el('choices').replaceChildren(...cells.map(cell=>{
 const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.checked=true;input.value=cell.id+'-'+cell.field;
 input.addEventListener('change',()=>{el('confirm').checked=false;sync()});
 label.append(input,document.createTextNode(' '+cell.id+' · '+labels[cell.field]+' · '+(cell.previous??'—')+' → '+cell.next));return label;
 }));sync();
}
function clearPacket(){raw='';cells=[];renderChoices()}
function load(text){clearPacket();try{cells=parsePacket(text);raw=text;renderChoices();status('ตรวจรายการแล้ว '+cells.length+' ช่อง · ยืนยันก่อนทดลอง')}catch(e){status(e.message)}}
el('demo').addEventListener('click',()=>{generation++;load(JSON.stringify(demoPacket()))});
el('reset').addEventListener('click',()=>{generation++;rows=mockRows();clearPacket();renderGrid();status('ล้างข้อมูลจำลองแล้ว')});
el('conflict').addEventListener('click',()=>{generation++;rows=mockRows();rows.find(r=>r.id==='00001').values.midExam=16;renderGrid();load(JSON.stringify(demoPacket()));status('จำลองคะแนนเดิมไม่ตรง 15/16 · ทดลองเพื่อดูการป้องกัน')});
el('file').addEventListener('change',async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;const rev=++generation;clearPacket();try{if(file.size>25000)throw Error('ไฟล์ใหญ่เกินกำหนด');const text=await file.text();if(rev===generation)load(text)}catch(err){if(rev===generation)status(err.message)}});
el('confirm').addEventListener('change',sync);
el('apply').addEventListener('click',()=>{if(el('apply').disabled)return;try{const result=rehearse(raw,rows,keys());rows=result.rows;renderGrid();status('จำลองสำเร็จ '+result.filled+' ช่อง · ค่าเดิมตรงแล้ว '+result.already+' ช่อง')}catch(e){status(e.message)}finally{el('confirm').checked=false;sync()}});
renderGrid();renderChoices();
