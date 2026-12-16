// V1.1 operation evidence archive: bounded, encrypted, emulator-only rehearsal.
// Not a full database backup; never restore a pending confirmation or delete a proof.
import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {Timestamp} from 'firebase-admin/firestore';
import {fingerprint,importJournalCollections} from '../lib/v1-score-import-server-emulator.ts';
const format='gradeflow-v1-import-evidence-1',limit=512*1024;
const aad=Buffer.from(format);
const equal=(a,b)=>canonical(a)===canonical(b);
function canonical(v){
 if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
 if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
 return JSON.stringify(v);
}
const hash=v=>createHash('sha256').update(canonical(v)).digest('hex');
function wire(v){
 if(v instanceof Timestamp)return {$timestamp:[v.seconds,v.nanoseconds]};
 if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return v;
 if(Array.isArray(v))return v.map(wire);
 if(v&&Object.getPrototypeOf(v)===Object.prototype)return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,wire(x)]));
 throw Error('unsupported evidence field');
}
function unwire(v){
 if(Array.isArray(v))return v.map(unwire);
 if(v&&typeof v==='object'){
  if(Object.hasOwn(v,'$timestamp')){
   if(Object.keys(v).length!==1||!Array.isArray(v.$timestamp)||v.$timestamp.length!==2)throw Error('invalid evidence timestamp');
   return new Timestamp(...v.$timestamp);
  }
  return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,unwire(x)]));
 }
 return v;
}
function requireLocal(db){
 if(!['demo-gradeflow','demo-gradeflow-import'].includes(db.projectId)||!/^127\.0\.0\.1:[1-9]\d{0,4}$/.test(process.env.FIRESTORE_EMULATOR_HOST??'')||process.env.NODE_ENV==='production'||process.env.VERCEL==='1')throw Error('isolated loopback evidence rehearsal only');
}
function keyCheck(key){if(!Buffer.isBuffer(key)||key.length!==32)throw Error('32-byte archive key required');}
export function sealImportEvidence(value,key){
 keyCheck(key);
 const plain=Buffer.from(JSON.stringify(value));
 if(plain.length>limit)throw Error('evidence exceeds limit');
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(aad);
 const encrypted=Buffer.concat([cipher.update(plain),cipher.final()]);
 return {format,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:encrypted.toString('base64')};
}
export function openImportEvidence(envelope,key){
 keyCheck(key);
 if(!envelope||Object.keys(envelope).length!==4||envelope.format!==format||typeof envelope.ciphertext!=='string'||envelope.ciphertext.length>Math.ceil(limit/3)*4||typeof envelope.iv!=='string'||envelope.iv.length!==16||typeof envelope.tag!=='string'||envelope.tag.length!==24)throw Error('invalid evidence envelope');
 try{
  const iv=Buffer.from(envelope.iv,'base64'),tag=Buffer.from(envelope.tag,'base64'),body=Buffer.from(envelope.ciphertext,'base64');
  if(iv.length!==12||tag.length!==16||body.length>limit||body.toString('base64')!==envelope.ciphertext||iv.toString('base64')!==envelope.iv||tag.toString('base64')!==envelope.tag)throw Error('encoding');
  const decipher=createDecipheriv('aes-256-gcm',key,iv);decipher.setAAD(aad);decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(body),decipher.final()]).toString('utf8'));
 }catch{throw Error('evidence authentication failed');}
}
const scopeOf=p=>({courseId:p.courseId,workId:p.workId,roomId:p.roomId,subjectId:p.subjectId,termId:p.termId,maxScore:p.maxScore});
const sameWork=(a,b)=>a&&b&&['courseId','workId','roomId','subjectId','termId'].every(k=>a[k]===b[k]);
const pick=(data,keys)=>Object.fromEntries(keys.filter(k=>data&&Object.hasOwn(data,k)).map(k=>[k,data[k]]));
const docValue=s=>s.exists?wire(s.data()):null;
function paths(db,actor,input){
 const {canonicalRows,digest}=fingerprint(actor,input),scope=scopeOf(input),op=input.operationId;
 const course='teachingAssignments/'+scope.courseId,work=course+'/work/'+scope.workId,ns=importJournalCollections(db.projectId);
 const meta=[ns.pending+'/'+actor,work+'/importReceipts/'+op,ns.cancelled+'/'+actor+'/operations/'+op,ns.reconciled+'/'+actor+'/operations/'+op];
 const source=[course,work,...canonicalRows.flatMap(r=>['students/'+r.id,course+'/roster/'+r.id,work+'/submissions/'+r.id,work+'/submissions/'+r.id+'/history/import_'+op])];
 return {canonicalRows,digest,scope,op,meta,source};
}
async function snapshot(db,tx,actor,input){
 const p=paths(db,actor,input);
 const snaps=await tx.getAll(...[...p.meta,...p.source].map(path=>db.doc(path)));
 const [pending,receipt,cancelled,reconciled]=snaps.slice(0,4).map(docValue);
 const source=snaps.slice(4).map((s,i)=>{
  if(!s.exists)return null;
  const keys=i===0?['active','teacherUid','roomId','subjectId','termId']:i===1?['active','maxScore','importPending']:
   [['active'],['active','studentId'],['studentId','score','submitted','updatedBy','updatedAt','auditId'],['actor','beforeScore','beforeSubmitted','afterScore','afterSubmitted','at']][(i-2)%4];
  return wire(pick(s.data(),keys));
 });
 return {format,project:db.projectId,actor,input:wire(input),digest:p.digest,pending,receipt,cancelled,reconciled,source};
}
function validate(db,a){
 if(!a||a.format!==format||a.project!==db.projectId||!a.input||!Array.isArray(a.source))throw Error('evidence target mismatch');
 const p=paths(db,a.actor,a.input),[course,work]=a.source;
 if(a.digest!==p.digest||a.source.length!==p.source.length||!course||!work||course.roomId!==p.scope.roomId||course.subjectId!==p.scope.subjectId||course.termId!==p.scope.termId||!Number.isFinite(work.maxScore)||work.maxScore<=0)throw Error('evidence scope mismatch');
 const {pending,receipt,cancelled,reconciled}=a;
 if(!pending&&!receipt&&!cancelled&&!reconciled)throw Error('no operation evidence');
 if(pending&&(pending.actor!==a.actor||pending.version!==1||pending.digest!==p.digest||!equal(pending.payload,a.input)||typeof pending.syncAcknowledged!=='boolean'||!pending.createdAt?.$timestamp||cancelled||reconciled||pending.syncAcknowledged&&!receipt))throw Error('pending evidence mismatch');
 if(cancelled&&(cancelled.actor!==a.actor||!equal(cancelled.scope,p.scope)||!cancelled.cancelledAt?.$timestamp||receipt||reconciled))throw Error('cancellation evidence mismatch');
 if(receipt){
  const rowIds=p.canonicalRows.map(r=>r.id),updatedIds=p.canonicalRows.filter(r=>r.expected!==null).map(r=>r.id);
  if(receipt.version!==1||receipt.state!=='committed'||receipt.actor!==a.actor||receipt.digest!==p.digest||receipt.count!==rowIds.length||!equal(receipt.rowIds,rowIds)||!equal(receipt.updatedIds,updatedIds)||!receipt.committedAt?.$timestamp)throw Error('receipt evidence mismatch');
  // Narrow recovery: exact original scores and audits only, not later edits.
  for(let i=0;i<p.canonicalRows.length;i++){
   const r=p.canonicalRows[i],[student,roster,sub,audit]=a.source.slice(2+i*4,6+i*4);
   if(!student||roster?.studentId!==r.id||sub?.studentId!==r.id||sub.score!==r.score||sub.submitted!==true||sub.updatedBy!==a.actor||!equal(sub.updatedAt,receipt.committedAt)||r.score>work.maxScore)throw Error('source evidence mismatch');
   if(r.expected===null?(sub.auditId!=null||audit!==null):(sub.auditId!=='import_'+p.op||!audit||audit.actor!==a.actor||audit.beforeScore!==r.expected.score||audit.beforeSubmitted!==r.expected.submitted||audit.afterScore!==r.score||audit.afterSubmitted!==true||!equal(audit.at,receipt.committedAt)))throw Error('audit evidence mismatch');
  }
 }
 if(reconciled&&(!receipt||reconciled.actor!==a.actor||reconciled.version!==1||reconciled.reason!=='max-score-changed'||reconciled.digest!==p.digest||!equal(reconciled.previousScope,p.scope)||!sameWork(reconciled.scope,p.scope)||reconciled.scope.maxScore!==work.maxScore||reconciled.scope.maxScore===p.scope.maxScore||!equal(reconciled.committedAt,receipt.committedAt)||!reconciled.reconciledAt?.$timestamp))throw Error('reconciliation evidence mismatch');
 return p;
}
export async function captureImportEvidence(db,actor,input,key){
 requireLocal(db);keyCheck(key);
 const a=await db.runTransaction(tx=>snapshot(db,tx,actor,input),{readOnly:true});
 validate(db,a);
 return sealImportEvidence(a,key);
}
// No pending payload resurrection, score writes, overwrites or proof deletion.
// An operator must quiesce writers; the transaction rechecks all selected evidence.
// This is a single-operation repair rehearsal, not a full disaster restore.
export async function restoreImportEvidence(db,envelope,key){
 requireLocal(db);
 const a=openImportEvidence(envelope,key),p=validate(db,a);
 return db.runTransaction(async tx=>{
  const current=await snapshot(db,tx,a.actor,a.input);
  if(!equal(current.source,a.source)||!equal(current.pending,a.pending))throw Error('source or pending changed; review required');
  const fields=['receipt','cancelled','reconciled'],create=[];
  for(let i=0;i<fields.length;i++){
   const k=fields[i];
   if(equal(current[k],a[k]))continue;
   if(current[k]!==null||a[k]===null)throw Error('conflicting operation evidence');
   create.push([p.meta[i+1],a[k]]);
  }
  for(const [path,data] of create)tx.create(db.doc(path),unwire(data));
  return {created:create.length,replayed:create.length===0};
 });
}
