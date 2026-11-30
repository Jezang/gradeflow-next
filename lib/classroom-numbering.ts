export type ClassroomNumber={id:string;no:number};
export const validClassroomId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
export function parseClassroomNumbers(value:unknown):ClassroomNumber[]|null{
 if(!Array.isArray(value)||value.length>500)return null;
 const ids=new Set<string>(),numbers=new Set<number>(),out:ClassroomNumber[]=[];
 for(const row of value){if(!row||typeof row!=='object'||!validClassroomId(row.id)||typeof row.no!=='number'||!Number.isInteger(row.no)||row.no<1||row.no>500||ids.has(row.id)||numbers.has(row.no))return null;ids.add(row.id);numbers.add(row.no);out.push({id:row.id,no:row.no})}
 return out.sort((a,b)=>a.no-b.no);
}
export function mergeClassroomNumbers(current:ClassroomNumber[],changes:ClassroomNumber[]):ClassroomNumber[]|null{
 const merged=new Map(current.map(r=>[r.id,r]));for(const row of changes)merged.set(row.id,row);return parseClassroomNumbers([...merged.values()]);
}
export function sortByClassroomNumber<T extends {id:string}>(rows:readonly T[],numbers:ReadonlyMap<string,number>){
 return [...rows].sort((a,b)=>(numbers.get(a.id)??Infinity)-(numbers.get(b.id)??Infinity)||a.id.localeCompare(b.id,'th',{numeric:true}));
}
export function numberSearch(search:string,no:number|undefined){return no!==undefined&&/^\d{1,3}$/.test(search.trim())&&Number(search.trim())===no}
export function parseNumberSheet(rows:unknown[][]):ClassroomNumber[]|null{
 if(!rows.length||rows.length>501)return null;
 const header=rows[0].map(v=>String(v??'').trim().toLowerCase());
 if(header.length!==2||!['id','รหัสนักเรียน','รหัส','code'].includes(header[0])||!['no','เลขที่'].includes(header[1]))return null;
 const data=rows.slice(1).filter(row=>row.some(v=>v!==null&&v!==undefined&&v!=='')).map(row=>({id:typeof row[0]==='string'?row[0].trim():'',no:typeof row[1]==='number'?row[1]:typeof row[1]==='string'&&/^\d{1,3}$/.test(row[1].trim())?Number(row[1]):NaN,extra:row.slice(2).some(v=>v!=null&&v!=='')}));
 if(!data.length||data.some(r=>r.extra))return null;return parseClassroomNumbers(data);
}
