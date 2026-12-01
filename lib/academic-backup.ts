// Explicit academic draft coverage. No restore writes are authorized by this module.
export const ACADEMIC_BACKUP_COLLECTIONS=['qualitativeAssessments','termBonusDrafts','assessmentSettings','gradingSettings','assignmentCategories'] as const;
export type AcademicBackupKind=typeof ACADEMIC_BACKUP_COLLECTIONS[number];
export function academicBackupPath(path:string):AcademicBackupKind|null{
 const p=path.split('/');
 if(p[0]!=='teachingAssignments'||!(p.length===4||p.length===6&&p[4]==='history')||p.some(s=>!s||s==='.'||s==='..'||s.length>1500))return null;
 const kind=ACADEMIC_BACKUP_COLLECTIONS.find(k=>k===p[2]);if(!kind)return null;
 if(kind==='assessmentSettings'&&p[3]!=='preset'||kind==='gradingSettings'&&p[3]!=='profile')return null;
 return kind;
}
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const keys=(v:unknown,ks:string[]):v is Record<string,unknown>=>obj(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const integer=(v:unknown,min:number,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const nullable=(v:unknown,min:number,max:number)=>v===null||integer(v,min,max);
const hours=(v:unknown)=>v===null||typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=2000;
export function validAcademicValues(kind:AcademicBackupKind,v:unknown):boolean{
 switch(kind){
 case 'qualitativeAssessments':
  return keys(v,['character','reading','characterOverall','readingOverall','planned','attended'])&&Array.isArray(v.character)&&v.character.length===8&&v.character.every(n=>nullable(n,0,3))&&Array.isArray(v.reading)&&v.reading.length===5&&v.reading.every(n=>nullable(n,0,3))&&nullable(v.characterOverall,0,3)&&nullable(v.readingOverall,0,3)&&hours(v.planned)&&hours(v.attended)&&(v.planned===null||v.attended===null||typeof v.planned==='number'&&typeof v.attended==='number'&&v.attended<=v.planned);
 case 'termBonusDrafts':return keys(v,['midCents','finalCents'])&&nullable(v.midCents,0,5000)&&nullable(v.finalCents,0,5000);
 case 'assessmentSettings':return keys(v,['characterMask','readingMask'])&&integer(v.characterMask,0,255)&&integer(v.readingMask,0,31);
 case 'assignmentCategories':return keys(v,['category'])&&nullable(v.category,0,3);
 case 'gradingSettings':return keys(v,['template','criteria','mode','decimals','thresholdCents','bonusEnabled'])&&v.template==='30-20-30-20'&&Array.isArray(v.criteria)&&v.criteria.length===7&&v.criteria.every((n,i,a)=>integer(n,1,10000)&&(i===0||n<a[i-1]))&&typeof v.mode==='string'&&['nearest','up','down','custom','exact'].includes(v.mode)&&integer(v.decimals,0,2)&&integer(v.thresholdCents,1,100)&&typeof v.bonusEnabled==='boolean';
 }
}
function timestamp(v:unknown){return keys(v,['$type','seconds','nanoseconds'])&&v.$type==='timestamp'&&integer(v.seconds,-62135596800,253402300799)&&integer(v.nanoseconds,0,999999999)}
function id(v:unknown):v is string{return typeof v==='string'&&v.length>0&&v.length<=1500&&!v.includes('/')&&v!=='.'&&v!=='..'}
type Row={path:string;data:Record<string,unknown>};
export function inspectAcademicBackup(rows:ReadonlyMap<string,Record<string,unknown>>,equal:(a:unknown,b:unknown)=>boolean){
 const issues:string[]=[];const histories=new Map<string,Row[]>();
 for(const [path,data] of rows){
  const kind=academicBackupPath(path);if(!kind)continue;
  const p=path.split('/');
  if(p.length===6){const parent=p.slice(0,4).join('/'),list=histories.get(parent)??[];list.push({path,data});histories.set(parent,list);
   if(!keys(data,['before','after','revision','actor','at'])||!validAcademicValues(kind,data.before)||!validAcademicValues(kind,data.after)||equal(data.before,data.after)||!integer(data.revision,2,Number.MAX_SAFE_INTEGER)||!id(data.actor)||!timestamp(data.at))issues.push('ประวัติฉบับร่างไม่ถูกต้อง: '+path);
   continue;
  }
  const field=kind==='qualitativeAssessments'||kind==='termBonusDrafts'?'studentId':kind==='assignmentCategories'?'workId':'courseId';
  const base=p.slice(0,2).join('/');
  if(field==='studentId'&&(!rows.has('students/'+p[3])||!rows.has(base+'/roster/'+p[3])))issues.push('ไม่พบรายชื่อนักเรียนของฉบับร่าง: '+path);
  if(field==='workId'&&!rows.has(base+'/work/'+p[3]))issues.push('ไม่พบงานของฉบับร่าง: '+path);
  const fields=[field,'values','revision','updatedBy','updatedAt',...(data.revision===1?[]:['auditId'])];
  if(!keys(data,fields)||data[field]!==(field==='courseId'?p[1]:p[3])||!validAcademicValues(kind,data.values)||!integer(data.revision,1,Number.MAX_SAFE_INTEGER)||!id(data.updatedBy)||!timestamp(data.updatedAt)||(data.revision!==1&&!id(data.auditId)))issues.push('ข้อมูลฉบับร่างไม่ถูกต้อง: '+path);
 }
 for(const [path,data] of rows){
  if(!academicBackupPath(path)||path.split('/').length!==4)continue;
  if(!integer(data.revision,1,Number.MAX_SAFE_INTEGER))continue;
  const chain=(histories.get(path)??[]).slice().sort((a,b)=>Number(a.data.revision)-Number(b.data.revision));
  const last=chain.at(-1);
  if(chain.length!==Number(data.revision)-1||chain.some((h,i)=>h.data.revision!==i+2||i>0&&!equal(h.data.before,chain[i-1].data.after))||(last&&(!equal(last.data.after,data.values)||last.path.split('/').at(-1)!==data.auditId||last.data.actor!==data.updatedBy||!equal(last.data.at,data.updatedAt))))issues.push('ประวัติฉบับร่างไม่ต่อเนื่องหรือไม่ตรงกับค่าล่าสุด: '+path);
 }
 return issues;
}
export function academicRecoveryPreview(missing:readonly string[],changed:readonly string[]){
 return {missing:missing.filter(p=>academicBackupPath(p)!==null),changed:changed.filter(p=>academicBackupPath(p)!==null)};
}
