// Complete bounded inventory of import evidence in an isolated demo database.
// This does not restore academic documents or reactivate pending confirmations.
import {createHash} from 'node:crypto';
import {FieldPath} from 'firebase-admin/firestore';
import {fingerprint,importJournalCollections} from '../lib/v1-score-import-server-emulator.ts';
import {wire,receiptRows,validateReceiptRows} from './recovery-v2.mjs';
import {sealImportEvidence,openImportEvidence} from './v1-score-import-evidence.mjs';
const format='gradeflow-v1-import-inventory-1',cap=400;
const segmentedFormat='gradeflow-v1-import-inventory-segmented-1',largeCap=20000,pageSize=100,chunkBytes=480*1024,maxChunks=256,maxBytes=64*1024*1024;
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
async function inventory(db,tx,limit=cap){
 const ns=importJournalCollections(db.projectId);
 const docs=[];
 let scanned=0;
 for(const query of [db.collection(ns.pending),db.collectionGroup('importReceipts'),db.collectionGroup('operations')]){
  let cursor;
  for(;;){
   const q=query.orderBy(FieldPath.documentId()).limit(pageSize);
   const snap=await tx.get(cursor?q.startAfter(cursor):q);
   scanned+=snap.size;
   if(scanned>limit)throw Error('evidence inventory exceeds limit');
   for(const d of snap.docs){
    const root=d.ref.path.split('/')[0];
    if(root===ns.pending||root==='teachingAssignments'&&d.ref.path.split('/')[4]==='importReceipts'||[ns.cancelled,ns.reconciled].includes(root))docs.push(d);
    else if(d.ref.path.split('/').at(-2)==='importReceipts')throw Error('unexpected receipt path');
   }
   if(snap.size<pageSize)break;
   cursor=snap.docs.at(-1);
  }
 }
 const rows=ordered(docs.map(row));
 if(rows.length>limit)throw Error('evidence inventory exceeds limit');
 return rows;
}
function plan(project,rows,limit=cap){
 if(!Array.isArray(rows)||rows.length>limit||new Set(rows.map(r=>r.path)).size!==rows.length)throw Error('invalid evidence inventory');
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
 if(rows.length+refs.size>limit)throw Error('evidence inventory exceeds limit');
 return [...refs].sort();
}
async function readSources(db,tx,paths){
 if(!paths.length)return [];
 const rows=[];
 for(let i=0;i<paths.length;i+=pageSize){
  const snaps=await tx.getAll(...paths.slice(i,i+pageSize).map(p=>db.doc(p)));
  rows.push(...snaps.map(s=>({path:s.ref.path,data:s.exists?wire(s.data()):null})));
 }
 return rows;
}
function validate(db,a,limit=cap){
 if(a?.format!==format||a.project!==db.projectId||!Array.isArray(a.source))throw Error('inventory target mismatch');
 const refs=plan(db.projectId,a.evidence,limit);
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

// Larger captures use the same read-only transaction for all pages and sources.
// The encrypted manifest authenticates ordered ciphertext hashes and counts;
// chunks cannot be omitted, substituted, duplicated or reordered unnoticed.
const digest=value=>createHash('sha256').update(canonical(value)).digest('hex');
function sealSegments(a,key){
 const chunks=[],entries=[...a.evidence.map(r=>({kind:'evidence',...r})),...a.source.map(r=>({kind:'source',...r}))];
 let batch=[],bytes=0,total=0;
 const flush=()=>{
  if(!batch.length)return;
  if(chunks.length>=maxChunks)throw Error('segmented inventory exceeds limit');
  chunks.push(sealImportEvidence({format:segmentedFormat,index:chunks.length,rows:batch},key));
  batch=[];bytes=0;
 };
 for(const entry of entries){
  const n=Buffer.byteLength(JSON.stringify(entry))+1;
  total+=n;
  if(n>chunkBytes||total>maxBytes)throw Error('segmented inventory exceeds limit');
  if(batch.length>=pageSize||bytes+n>chunkBytes)flush();
  batch.push(entry);bytes+=n;
 }
 flush();
 const manifest=sealImportEvidence({format:segmentedFormat,project:a.project,evidenceCount:a.evidence.length,sourceCount:a.source.length,hashes:chunks.map(digest)},key);
 return {format:segmentedFormat,manifest,chunks};
}
function openSegments(db,archive,key){
 if(!archive||archive.format!==segmentedFormat||!Array.isArray(archive.chunks)||archive.chunks.length>maxChunks)throw Error('invalid segmented inventory');
 const m=openImportEvidence(archive.manifest,key);
 if(m?.format!==segmentedFormat||m.project!==db.projectId||!Array.isArray(m.hashes)||m.hashes.length!==archive.chunks.length||
    ![m.evidenceCount,m.sourceCount].every(n=>Number.isSafeInteger(n)&&n>=0)||m.evidenceCount+m.sourceCount>largeCap)throw Error('invalid segmented manifest');
 const a={format,project:db.projectId,evidence:[],source:[]};
 let total=0;
 for(let i=0;i<archive.chunks.length;i++){
  const chunk=archive.chunks[i];
  if(!chunk||typeof chunk.ciphertext!=='string'||chunk.ciphertext.length>Math.ceil(512*1024/3)*4||digest(chunk)!==m.hashes[i])throw Error('segmented chunk mismatch');
  const decoded=openImportEvidence(chunk,key);
  if(decoded?.format!==segmentedFormat||decoded.index!==i||!Array.isArray(decoded.rows)||!decoded.rows.length||decoded.rows.length>pageSize)throw Error('invalid segmented chunk');
  for(const {kind,path,data} of decoded.rows){
   if(kind!=='evidence'&&kind!=='source')throw Error('invalid segmented row');
   total+=Buffer.byteLength(JSON.stringify({kind,path,data}))+1;
   if(total>maxBytes||a.evidence.length+a.source.length>=largeCap)throw Error('segmented inventory exceeds limit');
   a[kind].push({path,data});
  }
 }
 if(a.evidence.length!==m.evidenceCount||a.source.length!==m.sourceCount)throw Error('segmented inventory count mismatch');
 return a;
}
export async function captureSegmentedImportInventory(db,key){
 requireLocal(db);
 const a=await db.runTransaction(async tx=>{
  await requirePaused(db,tx);
  const evidence=await inventory(db,tx,largeCap);
  const source=await readSources(db,tx,plan(db.projectId,evidence,largeCap));
  return {format,project:db.projectId,evidence,source};
 },{readOnly:true});
 validate(db,a,largeCap);
 return sealSegments(a,key);
}
export async function repairSegmentedImportInventory(db,archive,key){
 requireLocal(db);
 const a=openSegments(db,archive,key),refs=validate(db,a,largeCap);
 return db.runTransaction(async tx=>{
  await requirePaused(db,tx);
  const current=await inventory(db,tx,largeCap),source=await readSources(db,tx,refs);
  if(!equal(source,a.source))throw Error('academic source changed; review required');
  const expected=new Map(a.evidence.map(r=>[r.path,r.data])),live=new Map(current.map(r=>[r.path,r.data]));
  for(const r of current)if(!expected.has(r.path)||!equal(expected.get(r.path),r.data))throw Error('new or changed evidence; review required');
  const missing=a.evidence.filter(r=>!live.has(r.path));
  if(missing.some(r=>kind(db.projectId,r.path)==='pending'))throw Error('pending confirmation missing; quarantine and review required');
  // Never silently split a repair into partial commits.
  if(missing.length>cap||Buffer.byteLength(JSON.stringify(missing))>3*1024*1024)throw Error('atomic repair exceeds limit; isolated restore required');
  for(const r of missing)tx.create(db.doc(r.path),wire(r.data,true));
  return {created:missing.length,replayed:missing.length===0,pending:a.evidence.filter(r=>kind(db.projectId,r.path)==='pending').length};
 });
}
