// Test-only wallet snapshot/restore. Never connect to deployed Firestore.
import {createHash} from 'node:crypto';
import {Timestamp} from 'firebase-admin/firestore';
import {DEMO_IDS,DEMO_QR_SESSION,sessionId} from '../lib/qr-merit-rehearsal.ts';
import {COSTUME_CATALOG} from '../lib/merit-approval-rehearsal.ts';
import {HOUSE_CATALOG,ROOM_ITEMS} from '../lib/sakura-life.ts';
import {lifeView,profileView} from './sakura-wallet-emulator.mjs';
function guard(db,student){
 const m=/^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
 if(!m||Number(m[2])<1||Number(m[2])>65535||process.env.VERCEL==='1'||!/^demo-gf-wallet-[a-f0-9]{8}$/.test(db.projectId)||!DEMO_IDS.includes(student))throw Error('Local synthetic wallet required');
}
const hash=value=>createHash('sha256').update(value).digest('hex');
const key=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(id);
const actor=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id);
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const timestamp=t=>t instanceof Timestamp;
function encode(value){
 if(value instanceof Timestamp)return {$timestamp:[value.seconds,value.nanoseconds]};
 if(value===null||typeof value==='boolean'||typeof value==='string'||Number.isSafeInteger(value))return value;
 if(Array.isArray(value))return value.map(encode);
 if(!value||typeof value!=='object')throw Error('Unsupported snapshot value');
 return Object.fromEntries(Object.keys(value).sort().map(k=>{if(['__proto__','constructor','prototype'].includes(k))throw Error('Unsafe key');return [k,encode(value[k])]}));
}
function decode(value,depth=0){
 if(depth>12)throw Error('Snapshot nesting limit');
 if(value===null||typeof value==='boolean'||typeof value==='string'||Number.isSafeInteger(value))return value;
 if(Array.isArray(value))return value.map(v=>decode(v,depth+1));
 if(!value||typeof value!=='object')throw Error('Unsupported snapshot value');
 if(Object.hasOwn(value,'$timestamp')){
  const t=value.$timestamp;
  if(Object.keys(value).length!==1||!Array.isArray(t)||t.length!==2||!Number.isSafeInteger(t[0])||!integer(t[1])||t[1]>=1e9)throw Error('Invalid timestamp');
  return new Timestamp(t[0],t[1]);
 }
 return Object.fromEntries(Object.entries(value).map(([k,v])=>{if(['__proto__','constructor','prototype'].includes(k))throw Error('Unsafe key');return [k,decode(v,depth+1)]}));
}
function validate(student,w,events,requests){
 if(!w||!integer(w.balance)||!integer(w.reserved)||w.reserved>w.balance||!Array.isArray(w.owned)||new Set(w.owned).size!==w.owned.length||!w.approved||!integer(w.approved.before)||!integer(w.approved.after)||w.approved.before+w.approved.after>2||events.length>205||requests.length>100)throw Error('Invalid wallet snapshot');
 const eventMap=new Map(events.map(x=>[x.id,x.data])),requestMap=new Map(requests.map(x=>[x.id,x.data]));
 if(eventMap.size!==events.length||requestMap.size!==requests.length)throw Error('Duplicate document');
 let sum=0,attendance=0;const owned=[],approved={before:0,after:0},pending=[];
 for(const {id,data:e} of events){
  if(e.student!==student||!actor(e.actor)||!Number.isSafeInteger(e.delta)||!timestamp(e.at))throw Error('Invalid event');
  if(e.kind==='attendance'){
   const operation='attendance:'+sessionId(DEMO_QR_SESSION)+':'+student;
   if(e.operation!==operation||id!==hash(operation)||![2,5].includes(e.delta)||e.item!==null||++attendance>1)throw Error('Invalid attendance');
  }else if(['costume','furniture','house','furniture-gift'].includes(e.kind)){
   const catalog=e.kind==='costume'?COSTUME_CATALOG:e.kind==='house'?HOUSE_CATALOG:ROOM_ITEMS;
   const item=catalog.find(x=>x.id===e.item&&x.cost>0),operation=e.kind+':'+e.item;
   if(!item||e.operation!==operation||id!==hash(operation)||e.delta!==(e.kind==='furniture-gift'?0:-item.cost)||owned.includes(e.item))throw Error('Invalid purchase or gift');
   owned.push(e.item);
  }else if(e.kind==='request'||e.kind==='review'){
   if(!key(e.requestId)||id!==e.kind+'-'+e.requestId||!requestMap.has(e.requestId))throw Error('Orphan audit event');
  }else throw Error('Unknown event');
  sum+=e.delta;
 }
 for(const {id,data:q} of requests){
  const created=eventMap.get('request-'+id),reviewed=eventMap.get('review-'+id);
  if(!key(id)||q.student!==student||!['before','after'].includes(q.category)||![1,2].includes(q.points)||q.cost!==q.points*5||q.writeStatus!=='not-written'||!timestamp(q.createdAt)||!created||created.kind!=='request'||created.delta!==0||created.reserved!==q.cost||!created.at.isEqual(q.createdAt))throw Error('Invalid request');
  if(q.status==='pending'){
   if(reviewed||q.reviewer!==null||q.reason!=='')throw Error('Invalid pending request');
   pending.push({id,cost:q.cost});
  }else{
   if(!['approved','rejected'].includes(q.status)||!actor(q.reviewer)||typeof q.reason!=='string'||!q.reason.trim()||q.reason.length>200||!timestamp(q.reviewedAt)||q.reviewedAt.toMillis()<q.createdAt.toMillis()||!reviewed||reviewed.kind!=='review'||reviewed.actor!==q.reviewer||reviewed.reason!==q.reason||reviewed.decision!==q.status||reviewed.writeStatus!=='not-written'||reviewed.delta!==(q.status==='approved'?-q.cost:0)||!reviewed.at.isEqual(q.reviewedAt))throw Error('Invalid review');
   if(q.status==='approved')approved[q.category]+=q.points;
  }
 }
 if(sum!==w.balance||owned.sort().join('|')!==[...w.owned].sort().join('|')||approved.before!==w.approved.before||approved.after!==w.approved.after||pending.length>1||w.pending!==(pending[0]?.id??null)||w.reserved!==(pending[0]?.cost??0))throw Error('Ledger mismatch');
}
// Keep one read request in flight per transaction. Competing restores use the
// same read order; all reads and writes remain in the same atomic transaction.
async function readLedger(tx,ref,wallet){
 const events=await tx.get(ref.collection('events').limit(206));
 const requests=await tx.get(ref.collection('requests').limit(101));
 return {wallet:wallet.exists?wallet.data():null,events:events.docs.map(d=>({id:d.id,data:d.data()})),requests:requests.docs.map(d=>({id:d.id,data:d.data()}))};
}
async function readSnapshot(tx,ref){
 const wallet=await tx.get(ref);
 return readLedger(tx,ref,wallet);
}
export async function exportWalletSnapshot(db,student){
 guard(db,student);
 const data=await db.runTransaction(tx=>readSnapshot(tx,db.doc('sakuraWalletRehearsal/'+student)),{readOnly:true});
 validate(student,data.wallet,data.events,data.requests);
 const payload=encode({version:1,student,...data}),json=JSON.stringify(payload);
 if(Buffer.byteLength(json)>512000)throw Error('Snapshot too large');
 return {payload,sha256:hash(json)};
}
export async function restoreWalletSnapshot(db,student,snapshot){
 guard(db,student);
 const json=JSON.stringify(snapshot?.payload);
 if(typeof json!=='string'||Buffer.byteLength(json)>512000||hash(json)!==snapshot.sha256)throw Error('Snapshot integrity mismatch');
 const payload=decode(snapshot.payload);
 if(payload.version!==1||payload.student!==student||!Array.isArray(payload.events)||!Array.isArray(payload.requests))throw Error('Invalid snapshot scope');
 validate(student,payload.wallet,payload.events,payload.requests);
 const ref=db.doc('sakuraWalletRehearsal/'+student);
 return db.runTransaction(async tx=>{
  const existing=await readSnapshot(tx,ref);
  if(existing.wallet||existing.events.length||existing.requests.length){
   const current=encode({version:1,student,...existing});
   if(JSON.stringify(current)===JSON.stringify(encode(payload)))return {replayed:true,documents:1+payload.events.length+payload.requests.length};
   throw Error('Destination not empty or differs');
  }
  tx.create(ref,payload.wallet);
  for(const row of payload.events)tx.create(ref.collection('events').doc(row.id),row.data);
  for(const row of payload.requests)tx.create(ref.collection('requests').doc(row.id),row.data);
  return {replayed:false,documents:1+payload.events.length+payload.requests.length};
 });
}

// V2 is a separate emulator-only snapshot format. V1 wallet exports remain compatible.
// Never restore sharing consent, classroom policy, auth bindings, or grade records.
async function readLifeBundle(tx,refs){
 const [wallet,life,profile]=await tx.getAll(refs.wallet,refs.life,refs.profile);
 const w=await readLedger(tx,refs.wallet,wallet);
 return {...w,life:life.exists?life.data():null,profile:profile.exists?profile.data():null};
}
function lifeRefs(db,student){
 return {wallet:db.doc('sakuraWalletRehearsal/'+student),life:db.doc('sakuraLifeRehearsal/'+student),profile:db.doc('sakuraProfileRehearsal/'+student)};
}
function checkedBundle(student,data){
 if(!Array.isArray(data.events)||!Array.isArray(data.requests))throw Error('Invalid bundle ledger');
 if(data.wallet===null){
  if(data.events.length||data.requests.length)throw Error('Orphan wallet ledger');
 }else validate(student,data.wallet,data.events,data.requests);
 const owned=data.wallet?.owned??[];
 if(data.life===null&&data.profile===null&&data.wallet===null)throw Error('Empty life bundle');
 const audited=raw=>{
  if(!raw||!actor(raw.updatedBy)||!timestamp(raw.updatedAt)||!integer(raw.revision)||raw.revision<1)throw Error('Invalid saved audit');
  return {updatedBy:raw.updatedBy,updatedAt:raw.updatedAt};
 };
 let life=null,profile=null;
 if(data.life!==null){
  const audit=audited(data.life),view=lifeView({exists:true,data:()=>data.life},student,owned);
  life={...view,...audit,shared:false};
 }
 if(data.profile!==null){
  const audit=audited(data.profile),view=profileView({exists:true,data:()=>data.profile},owned);
  profile={revision:view.revision,animal:view.animal,slots:view.slots,...audit};
 }
 return {wallet:data.wallet,events:data.events,requests:data.requests,life,profile};
}
export async function exportLifeSnapshot(db,student){
 guard(db,student);
 const data=await db.runTransaction(tx=>readLifeBundle(tx,lifeRefs(db,student)),{readOnly:true});
 const payload=encode({version:2,student,...checkedBundle(student,data)}),json=JSON.stringify(payload);
 if(Buffer.byteLength(json)>512000)throw Error('Snapshot too large');
 return {payload,sha256:hash(json)};
}
export async function restoreLifeSnapshot(db,student,snapshot){
 guard(db,student);
 const json=JSON.stringify(snapshot?.payload);
 if(typeof json!=='string'||Buffer.byteLength(json)>512000||hash(json)!==snapshot.sha256)throw Error('Snapshot integrity mismatch');
 const payload=decode(snapshot.payload);
 if(payload.version!==2||payload.student!==student)throw Error('Invalid life snapshot scope');
 const data=checkedBundle(student,payload),expected=encode({version:2,student,...data});
 if(JSON.stringify(expected)!==JSON.stringify(encode(payload)))throw Error('Unexpected or nonprivate snapshot data');
 const refs=lifeRefs(db,student),documents=Number(data.wallet!==null)+Number(data.life!==null)+Number(data.profile!==null)+data.events.length+data.requests.length;
 return db.runTransaction(async tx=>{
  const existing=await readLifeBundle(tx,refs);
  if(existing.wallet!==null||existing.events.length||existing.requests.length||existing.life!==null||existing.profile!==null){
   // Compare the raw destination, not a normalized private projection: existing consent
   // or any other change must prevent overwriting, including a replay of old data.
   if(JSON.stringify(encode({version:2,student,...existing}))===JSON.stringify(expected))return {replayed:true,documents};
   throw Error('Destination not empty or differs');
  }
  if(data.wallet!==null)tx.create(refs.wallet,data.wallet);
  for(const row of data.events)tx.create(refs.wallet.collection('events').doc(row.id),row.data);
  for(const row of data.requests)tx.create(refs.wallet.collection('requests').doc(row.id),row.data);
  if(data.life!==null)tx.create(refs.life,data.life);
  if(data.profile!==null)tx.create(refs.profile,data.profile);
  return {replayed:false,documents};
 });
}
