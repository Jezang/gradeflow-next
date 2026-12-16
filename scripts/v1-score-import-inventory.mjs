// Complete bounded inventory of import evidence in an isolated demo database.
// This does not restore academic documents or reactivate pending confirmations.
import {fingerprint,importJournalCollections} from '../lib/v1-score-import-server-emulator.ts';
import {wire,receiptRows,validateReceiptRows} from './recovery-v2.mjs';
import {sealImportEvidence,openImportEvidence} from './v1-score-import-evidence.mjs';
const format='gradeflow-v1-import-inventory-1',cap=400;
const safe=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(s)&&!/^__.*__$/.test(s);
const canonical=v=>Array.isArray(v)?'['+v.map(canonical).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}':JSON.stringify(v);
const equal=(a,b)=>canonical(a)===canonical(b);
const ordered=rows=>[...rows].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
const row=s=>({path:s.ref.path,data:wire(s.data())});
const scope=s=>s&&['courseId','workId','roomId','subjectId','termId'].every(k=>safe(s[k]))&&Number.isFinite(s.maxScore)&&s.maxScore>0&&s.maxScore<=1000;
const workPath=s=>'teachingAssignments/'+s.courseId+'/work/'+s.workId;
const receiptPath=(s,op)=>workPath(s)+'/importReceipts/'+op;
const timestamp=t=>t?.$type==='timestamp'&&Number.isSafeInteger(t.seconds)&&Number.isInteger(t.nanoseconds)&&t.nanoseconds>=0&&t.nanoseconds<1e9;
const sameWork=(a,b)=>['courseId','workId','roomId','subjectId','termId'].every(k=>a[k]===b[k]);
function requireLocal(db){
 const host=/^127\.0\.0\.1:([1-9]\d{0,4})$/.exec(process.env.FIRESTORE_EMULATOR_HOST??'');
 if(!['demo-gradeflow','demo-gradeflow-import'].includes(db.projectId)||!host||Number(host[1])>65535||process.env.NODE_ENV==='production'||process.env.VERCEL==='1'||process.env.V1_SCORE_IMPORT_EMULATOR_CONTROL_REQUIRED!=='true')throw Error('paused isolated import inventory rehearsal only');
}
async function requirePaused(db,tx){
 const c=(await tx.get(db.doc('portalConfig/v1SyntheticScoreImport'))).data();
 if(c?.version!==1||c.project!==db.projectId||c.enabled!==false||c.maintenance!==true)throw Error('explicit import pause required');
}
function kind(project,path){
 const p=path.split('/'),ns=importJournalCollections(project);
 if(!p.every(safe))throw Error('invalid evidence path');
 if(p.length===6&&p[0]==='teachingAssignments'&&p[2]==='work'&&p[4]==='importReceipts')return 'receipt';
 if(p.length===2&&p[0]===ns.pending)return 'pending';
 if(p.length===4&&p[2]==='operations'&&p[0]===ns.cancelled)return 'cancelled';
 if(p.length===4&&p[2]==='operations'&&p[0]===ns.reconciled)return 'reconciled';
 throw Error('invalid evidence path');
}
async function inventory(db,tx){
 const ns=importJournalCollections(db.projectId);
 const pending=await tx.get(db.collection(ns.pending).limit(cap+1));
 const receipts=await tx.get(db.collectionGroup('importReceipts').limit(cap+1));
 const operations=await tx.get(db.collectionGroup('operations').limit(cap+1));
 if([pending,receipts,operations].some(s=>s.size>cap))throw Error('evidence inventory exceeds limit');
 const rows=ordered([...pending.docs,...receipts.docs,...operations.docs.filter(d=>[ns.cancelled,ns.reconciled].includes(d.ref.path.split('/')[0]))].map(row));
 if(rows.length>cap)throw Error('evidence inventory exceeds limit');
 return rows;
}
function plan(project,rows){
 if(!Array.isArray(rows)||rows.length>cap||new Set(rows.map(r=>r.path)).size!==rows.length)throw Error('invalid evidence inventory');
 const map=new Map(rows.map(r=>[r.path,r.data])),refs=new Set();
 const ns=importJournalCollections(project);
 for(const {path,data:d} of rows){
  const k=kind(project,path),p=path.split('/');
  wire(d,true);
  if(k==='receipt'){
   const work=p.slice(0,4).join('/');refs.add(work);refs.add(p.slice(0,2).join('/'));
   for(const r of receiptRows(path,d))for(const ref of [r.student,r.roster,r.submission,r.audit])if(ref)refs.add(ref);
   continue;
  }
  const actor=p[1],op=k==='pending'?d.payload?.operationId:p[3],s=k==='pending'?d.payload:d.scope;
  if(d.actor!==actor||!safe(op)||!scope(s))throw Error('invalid operation evidence');
  const receipt=map.get(receiptPath(s,op)),cancel=map.get(ns.cancelled+'/'+actor+'/operations/'+op),reconcile=map.get(ns.reconciled+'/'+actor+'/operations/'+op);
  if(k==='pending'){
   const f=fingerprint(actor,d.payload);
   if(d.version!==1||d.digest!==f.digest||!timestamp(d.createdAt)||typeof d.syncAcknowledged!=='boolean'||cancel||reconcile||d.syncAcknowledged&&!receipt||receipt&&(receipt.actor!==actor||receipt.digest!==d.digest))throw Error('invalid pending evidence');
   const work=workPath(s),course=work.split('/').slice(0,2).join('/');
   refs.add(course);refs.add(work);
   for(const r of f.canonicalRows)for(const ref of ['students/'+r.id,course+'/roster/'+r.id,work+'/submissions/'+r.id,work+'/submissions/'+r.id+'/history/import_'+op])refs.add(ref);
  }else if(k==='cancelled'){
   if(!timestamp(d.cancelledAt)||receipt||reconcile||d.reason!==undefined&&d.reason!=='max-score-changed')throw Error('invalid cancellation evidence');
  }else{
   if(d.version!==1||d.reason!=='max-score-changed'||!scope(d.previousScope)||!sameWork(s,d.previousScope)||s.maxScore===d.previousScope.maxScore||!receipt||cancel||receipt.actor!==actor||receipt.digest!==d.digest||!timestamp(d.reconciledAt)||!equal(receipt.committedAt,d.committedAt))throw Error('invalid reconciliation evidence');
  }
 }
 if(rows.length+refs.size>cap)throw Error('evidence inventory exceeds limit');
 return [...refs].sort();
}
async function readSources(db,tx,paths){
 if(!paths.length)return [];
 const snaps=await tx.getAll(...paths.map(p=>db.doc(p)));
 return snaps.map(s=>({path:s.ref.path,data:s.exists?wire(s.data()):null}));
}
function validate(db,a){
 if(a?.format!==format||a.project!==db.projectId||!Array.isArray(a.source))throw Error('inventory target mismatch');
 const refs=plan(db.projectId,a.evidence);
 if(!equal(a.source.map(r=>r.path),refs))throw Error('incomplete source inventory');
 for(const r of a.source)if(r.data!==null)wire(r.data,true);
 validateReceiptRows(db.projectId,[...a.evidence.filter(r=>kind(db.projectId,r.path)==='receipt'),...a.source.filter(r=>r.data!==null)]);
 return refs;
}
export async function captureImportInventory(db,key){
 requireLocal(db);
 const a=await db.runTransaction(async tx=>{
  await requirePaused(db,tx);
  const evidence=await inventory(db,tx);
  const source=await readSources(db,tx,plan(db.projectId,evidence));
  return {format,project:db.projectId,evidence,source};
 },{readOnly:true});
 validate(db,a);
 return sealImportEvidence(a,key);
}
export async function restoreImportInventory(db,envelope,key){
 requireLocal(db);
 const a=openImportEvidence(envelope,key),refs=validate(db,a);
 return db.runTransaction(async tx=>{
  await requirePaused(db,tx);
  const current=await inventory(db,tx),source=await readSources(db,tx,refs);
  if(!equal(source,a.source))throw Error('academic source changed; review required');
  const expected=new Map(a.evidence.map(r=>[r.path,r.data])),live=new Map(current.map(r=>[r.path,r.data]));
  for(const r of current)if(!expected.has(r.path)||!equal(expected.get(r.path),r.data))throw Error('new or changed evidence; review required');
  const missing=a.evidence.filter(r=>!live.has(r.path));
  if(missing.some(r=>kind(db.projectId,r.path)==='pending'))throw Error('pending confirmation missing; quarantine and review required');
  for(const r of missing)tx.create(db.doc(r.path),wire(r.data,true));
  return {created:missing.length,replayed:missing.length===0,pending:a.evidence.filter(r=>kind(db.projectId,r.path)==='pending').length};
 });
}
