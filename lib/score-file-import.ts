import {parseExamCsv,previewExam,type ExamRoster} from './exam-import-preview.ts';
export type ScoreFile={headers:string[];rows:string[][]};
export function parseScoreCsv(text:string):ScoreFile{return parseExamCsv(text)}
// Never evaluate formulas or guess leading zeroes lost by spreadsheet software.
export function parseScoreCells(cells:unknown[][]):ScoreFile{
 if(cells.length<2||cells.length>1501||cells[0].length<2||cells[0].length>100)throw Error('รองรับ 1–1,500 แถว และไม่เกิน 100 คอลัมน์');
 const rows=cells.map(row=>{
  if(row.length!==cells[0].length)throw Error('จำนวนคอลัมน์ไม่ตรงกัน');
  return row.map(v=>{
   if(v===null||v===undefined)return '';
   if(typeof v==='string'&&v.length<=2000)return v;
   if(typeof v==='number'&&Number.isFinite(v))return String(v);
   throw Error('ใช้เฉพาะข้อความและตัวเลข ไม่รองรับสูตรหรือเซลล์ชนิดพิเศษ');
  });
 });
 const headers=rows[0].map(x=>x.trim()),body=rows.slice(1).filter(row=>row.some(v=>v.trim()!==''));
 if(headers.some(h=>!h||h.length>200)||new Set(headers).size!==headers.length||!body.length)throw Error('หัวตารางซ้ำ ว่าง หรือไม่พบข้อมูล');
 return {headers,rows:body};
}
export async function parseScoreXlsx(bytes:ArrayBuffer):Promise<ScoreFile>{
 if(bytes.byteLength>2*1024*1024)throw Error('ไฟล์ต้องไม่เกิน 2 MB');
 const {default:{Workbook}}=await import('exceljs');const workbook=new Workbook();await workbook.xlsx.load(bytes);
 const sheet=workbook.worksheets[0];
 if(workbook.worksheets.length!==1||!sheet||sheet.rowCount>1501||sheet.columnCount>100)throw Error('ใช้แผ่นงานเดียว ไม่เกิน 1,500 แถวและ 100 คอลัมน์');
 return parseScoreCells(Array.from({length:sheet.rowCount},(_,i)=>Array.from({length:sheet.columnCount},(_,j)=>sheet.getRow(i+1).getCell(j+1).value)));
}
export type ScoreRoster=ExamRoster&{no?:number;name?:string};
export function previewScoreFile(input:{file:ScoreFile;idCol:number;scoreCol:number;mode:'id'|'roll';roster:ScoreRoster[];max:number;numberingReady:boolean;confirmed:boolean}){
 const {file,idCol,scoreCol,mode,roster,max,confirmed,numberingReady}=input;
 if(!confirmed||!['id','roll'].includes(mode)||!Number.isInteger(idCol)||!Number.isInteger(scoreCol)||idCol===scoreCol||idCol<0||scoreCol<0||idCol>=file.headers.length||scoreCol>=file.headers.length)throw Error('เลือกคอลัมน์และยืนยันห้องปลายทางก่อน');
 const byNo=new Map<number,string>();
 if(mode==='roll'){
  if(!numberingReady)throw Error('ยังไม่ได้ยืนยันทะเบียนเลขที่');
  for(const r of roster){
   if(r.no===undefined)continue;
   if(!Number.isSafeInteger(r.no)||r.no<1||r.no>500||byNo.has(r.no))throw Error('เลขที่ในทะเบียนไม่ถูกต้องหรือซ้ำ');
   byNo.set(r.no,r.id);
  }
  if(!byNo.size)throw Error('ไม่พบทะเบียนเลขที่');
 }
 const rows:string[][]=[];let unmatched=0;
 for(const row of file.rows){
  if(row.length!==file.headers.length)throw Error('คอลัมน์ไม่ครบ');
  const raw=row[idCol].trim();
  const id=mode==='roll'?(/^\d{1,3}$/.test(raw)?byNo.get(Number(raw)):undefined):raw;
  if(!id){unmatched++;continue}
  rows.push([id,row[scoreCol]]);
 }
 const result=previewExam({rows,idCol:0,scoreCol:1,rawMax:max,targetMax:max,decimals:2,roster});
 // Direct score imports do not silently round precision: reject a value that would change.
 const results=result.results.map(r=>r.raw!==null&&r.proposed!==r.raw?{...r,proposed:null,state:'invalid' as const}:r);
 return {...result,results,unmatched:unmatched+result.badId+result.outside};
}
