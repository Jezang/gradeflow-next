export type Period={period:number;start:string;end:string};
export type Slot={day:number;period:number;kind:'class';subjectCode:string;room:string;location:string}|{day:number;period:number;kind:'break'|'activity';label:string};
export type Timetable={schema:'gradeflow-timetable-v1';teacher:string;sourceNumber:string;term:string;periods:Period[];slots:Slot[]};
function obj(x:unknown):Record<string,unknown>{if(!x||typeof x!=='object'||Array.isArray(x))throw Error('รูปแบบข้อมูลไม่ถูกต้อง');return x as Record<string,unknown>}
function str(x:unknown,max=100){if(typeof x!=='string'||!x.trim()||x.length>max||/[\u0000-\u001f]/.test(x))throw Error('ข้อความไม่ถูกต้อง');return x.trim()}
export function clockMinutes(s:string){if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s))throw Error('เวลาไม่ถูกต้อง');return Number(s.slice(0,2))*60+Number(s.slice(3))}
export function parseTimetable(input:unknown):Timetable{
 const x=obj(input);if(x.schema!=='gradeflow-timetable-v1'||!Array.isArray(x.periods)||x.periods.length<1||x.periods.length>12||!Array.isArray(x.slots)||x.slots.length>60)throw Error('ไฟล์ตารางสอนไม่ถูกต้อง');
 const periods=x.periods.map((p,i)=>{const q=obj(p),start=str(q.start,5),end=str(q.end,5);if(q.period!==i+1||clockMinutes(start)>=clockMinutes(end))throw Error('คาบไม่ถูกต้อง');return {period:i+1,start,end}});
 if(periods.some((p,i)=>i>0&&clockMinutes(p.start)<clockMinutes(periods[i-1].end)))throw Error('เวลาคาบทับกัน');
 const keys=new Set<string>();
 const slots:Slot[]=x.slots.map(s=>{const a=obj(s),day=Number(a.day),period=Number(a.period);if(a.day!==day||a.period!==period||!Number.isInteger(day)||day<1||day>5||!Number.isInteger(period)||period<1||period>periods.length||keys.has(day+'-'+period))throw Error('คาบซ้ำหรือวันไม่ถูกต้อง');keys.add(day+'-'+period);if(a.kind==='class')return {day,period,kind:'class',subjectCode:str(a.subjectCode,40),room:str(a.room,40),location:str(a.location,40)};if(a.kind==='break'||a.kind==='activity')return {day,period,kind:a.kind,label:str(a.label)};throw Error('ประเภทคาบไม่ถูกต้อง')});
 return {schema:'gradeflow-timetable-v1',teacher:str(x.teacher),sourceNumber:str(x.sourceNumber,20),term:str(x.term,30),periods,slots};
}
export function timetableDay(t:Timetable,day:number,minute:number){
 const classes=t.slots.filter(s=>s.day===day&&s.kind==='class').sort((a,b)=>a.period-b.period);
 const current=classes.find(s=>clockMinutes(t.periods[s.period-1].start)<=minute&&minute<clockMinutes(t.periods[s.period-1].end))??null;
 const next=classes.find(s=>clockMinutes(t.periods[s.period-1].start)>minute)??null;
 return {current,next};
}
