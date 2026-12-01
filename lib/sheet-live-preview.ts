import {sheetScoreColumns,type SheetColumn} from './sheet-grade-sync.ts';
export type LiveCell={value:string|number|boolean|null;formula:boolean};
export type LiveSheet={name:string;columns:SheetColumn[];rows:{row:number;name:string;studentId?:string;cells:LiveCell[]}[];warnings:string[]};
export type Pilot={courseId:string;spreadsheetId:string;sheetId:number;lastRow:number;columnCount:number};
export function pilotBinding(raw:string|undefined,courseId:string):Pilot|null{
 try{
  const p=JSON.parse(raw??'');
  if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='columnCount,courseId,lastRow,sheetId,spreadsheetId'||p.courseId!==courseId||
    !/^[A-Za-z0-9_-]{1,60}$/.test(p.courseId)||typeof p.spreadsheetId!=='string'||!/^[A-Za-z0-9_-]{10,200}$/.test(p.spreadsheetId)||
    !Number.isSafeInteger(p.sheetId)||p.sheetId<0||p.sheetId>2147483647||!Number.isSafeInteger(p.lastRow)||p.lastRow<5||p.lastRow>504||
    !Number.isSafeInteger(p.columnCount)||p.columnCount<4||p.columnCount>100)return null;
  return p;
 }catch{return null}
}
type GridRange={sheetId?:number;startRowIndex?:number;endRowIndex?:number;startColumnIndex?:number;endColumnIndex?:number};
type Value={stringValue?:string;numberValue?:number;boolValue?:boolean;formulaValue?:string};
type Cell={userEnteredValue?:Value;effectiveValue?:Value};
type Sheet={properties?:{sheetId?:number;title?:string;hidden?:boolean;sheetType?:string;gridProperties?:{rowCount?:number;columnCount?:number}};merges?:GridRange[];protectedRanges?:{range?:GridRange;namedRangeId?:string;tableId?:string}[];data?:{startRow?:number;startColumn?:number;rowData?:{values?:Cell[]}[]}[]};
function scalar(v:Value|undefined):LiveCell['value']{return v?.numberValue??v?.stringValue??v?.boolValue??null}
export function parsePilotSheet(payload:{spreadsheetId?:string;sheets?:Sheet[]},p:Pilot):LiveSheet{
 const s=payload.sheets?.find(x=>x.properties?.sheetId===p.sheetId);
 if(payload.spreadsheetId!==p.spreadsheetId||!s||s.properties?.hidden||s.properties?.sheetType!=='GRID'||typeof s.properties.title!=='string'||
  (s.properties.gridProperties?.rowCount??0)<p.lastRow||(s.properties.gridProperties?.columnCount??0)!==p.columnCount)throw Error('Pilot layout changed');
 const data=s.data;
 if(!data||data.length!==1||(data[0].startRow??0)!==0||(data[0].startColumn??0)!==0)throw Error('Unexpected grid');
 const rowsData=data[0].rowData??[];
 const get=(r:number,c:number)=>rowsData[r]?.values?.[c];
 const headers=Array.from({length:4},(_,r)=>Array.from({length:p.columnCount},(_,c)=>scalar(get(r,c)?.userEnteredValue)));
 const withIds=headers[0][2]==='รหัสนักเรียน';
 const blocked=new Set<number>(),warnings:string[]=[];
 const intersects=(range:GridRange,c:number)=> (range.sheetId===undefined||range.sheetId===p.sheetId)&&(range.startRowIndex??0)<p.lastRow&&(range.endRowIndex??Infinity)>4&&(range.startColumnIndex??0)<=c&&(range.endColumnIndex??Infinity)>c;
 for(let c=3;c<p.columnCount;c++){
  if(s.merges?.some(m=>intersects(m,c))||s.protectedRanges?.some(pr=>!pr.range||intersects(pr.range,c)))blocked.add(c+1);
  for(let r=3;r<p.lastRow;r++){const cell=get(r,c);if(cell?.userEnteredValue?.formulaValue!==undefined||(cell?.userEnteredValue===undefined&&cell?.effectiveValue!==undefined&&scalar(cell.effectiveValue)!==null))blocked.add(c+1)}
 }
 if(s.merges?.some(m=>intersects(m,2)))warnings.push('คอลัมน์ C มีเซลล์ผสาน ห้ามใช้เป็นช่องรหัสโดยยังไม่ตรวจสอบ');
 if(!withIds)warnings.push('ยังไม่มีรหัสนักเรียนในชีต · เปรียบเทียบเพื่อทบทวนชื่อเท่านั้น ห้ามใช้เขียนคะแนน');
 const rows:LiveSheet['rows']=[];
 for(let r=4;r<p.lastRow;r++){
  const number=scalar(get(r,0)?.userEnteredValue),name=scalar(get(r,1)?.userEnteredValue),id=scalar(get(r,2)?.userEnteredValue);
  if(!/^\d+$/.test(String(number??''))||typeof name!=='string'||!name.trim()||name.length>200||
     (withIds&&(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,60}$/.test(id))))throw Error('Pilot roster layout changed');
  rows.push({row:r+1,name,...(withIds?{studentId:id as string}:{}),cells:Array.from({length:p.columnCount},(_,c)=>{
    const cell=get(r,c);return {value:scalar(cell?.userEnteredValue),formula:blocked.has(c+1)||cell?.userEnteredValue?.formulaValue!==undefined}
  })});
 }
 // The bounded request includes one sentinel row after the confirmed roster, when present.
 const extra=rowsData[p.lastRow]?.values??[];
 if(extra.some(c=>c.userEnteredValue!==undefined||c.effectiveValue!==undefined))throw Error('Pilot roster extended');
 if(new Set(rows.map((_,i)=>String(scalar(get(i+4,0)?.userEnteredValue)))).size!==rows.length)throw Error('Duplicate roll numbers');
 return {name:s.properties.title,columns:sheetScoreColumns(headers,[...blocked]),rows,warnings};
}
