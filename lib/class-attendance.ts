export const ATTENDANCE_LABELS={present:'มา',late:'สาย',leave:'ลา',absent:'ขาด'} as const;
export type ClassAttendance=keyof typeof ATTENDANCE_LABELS;
export function validAttendance(value:unknown):value is ClassAttendance{return typeof value==='string'&&Object.hasOwn(ATTENDANCE_LABELS,value)}
export function classSessionKey(date:string,period:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||! /^(?:[1-9]|1[0-2])$/.test(period))return null;
 const time=Date.parse(date+'T00:00:00Z');
 if(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==date)return null;
 return date+'_'+period;
}
export function attendanceSummary(ids:readonly string[],marks:ReadonlyMap<string,ClassAttendance>){
 const counts={present:0,late:0,leave:0,absent:0,unmarked:0};
 for(const id of new Set(ids)){const mark=marks.get(id);if(validAttendance(mark))counts[mark]++;else counts.unmarked++}
 return counts;
}
export function attendanceMeritPreview(status:ClassAttendance,present:number,late:number){
 if(![present,late].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100)||late>present)return null;
 return status==='present'?present:status==='late'?late:0;
}
