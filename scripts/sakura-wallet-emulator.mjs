// Local emulator rehearsal only. Never import from application routes.
import {createHash} from 'node:crypto';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore,FieldValue} from 'firebase-admin/firestore';
import {DEMO_IDS,DEMO_QR_SESSION,checkIn,demoQr} from '../lib/qr-merit-rehearsal.ts';
import {COSTUME_CATALOG,TEACHER} from '../lib/merit-approval-rehearsal.ts';
export function openWalletEmulator(project){
 const m=/^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
 if(!m||Number(m[2])<1||Number(m[2])>65535||!/^demo-gf-wallet-[a-f0-9]{8}$/.test(project)||process.env.VERCEL==='1')throw Error('Local synthetic emulator required');
 const app=initializeApp({projectId:project},project),db=getFirestore(app);
 return {db,close:async()=>{await db.terminate();await deleteApp(app)}};
}
function guardWallet(db,student){
 if(!/^demo-gf-wallet-[a-f0-9]{8}$/.test(db.projectId)||!DEMO_IDS.includes(student))throw Error('Invalid synthetic student or project');
 const m=/^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
 if(!m||Number(m[2])<1||Number(m[2])>65535||process.env.VERCEL==='1')throw Error('Local emulator required');
}
function storedWallet(snap){
 const w=snap.exists?snap.data():{balance:0,owned:[]};
 const value={...w,reserved:w.reserved??0,pending:w.pending??null,approved:w.approved??{before:0,after:0}};
 if(!Number.isSafeInteger(value.balance)||value.balance<0||!Array.isArray(value.owned)||!Number.isSafeInteger(value.reserved)||value.reserved<0||value.reserved>value.balance||((value.pending===null)!==(value.reserved===0))||!['before','after'].every(k=>Number.isSafeInteger(value.approved[k])&&value.approved[k]>=0)||value.approved.before+value.approved.after>2)throw Error('Invalid stored wallet');
 return value;
}
export async function applyWalletDemo(db,actor,student,action){
 // Actors are fixture strings, not authenticated credentials. No external API.
 guardWallet(db,student);if(actor!==student)throw Error('Invalid synthetic actor');
 let key,delta,kind,item=null;
 if(action.kind==='attendance'){
  const [mark]=checkIn(DEMO_QR_SESSION,action.token,student,action.at,[]);
  key='attendance:'+mark.id;delta=mark.status==='present'?5:2;kind='attendance';
 }else if(action.kind==='costume'){
  const entry=COSTUME_CATALOG.find(i=>i.id===action.item&&i.cost>0);
  if(!entry)throw Error('Unknown paid item');
  key='costume:'+entry.id;delta=-entry.cost;kind='costume';item=entry.id;
 }else throw Error('Unsupported operation');
 const id=createHash('sha256').update(key).digest('hex');
 const wallet=db.doc('sakuraWalletRehearsal/'+student),event=wallet.collection('events').doc(id);
 return db.runTransaction(async tx=>{
  const [w,e]=await Promise.all([tx.get(wallet),tx.get(event)]);
  const current=storedWallet(w);
  if(e.exists)return {balance:current.balance,replayed:true};
  if(current.balance+delta<current.reserved||item&&current.owned.includes(item))throw Error('Insufficient balance or duplicate ownership');
  const next={...current,balance:current.balance+delta,owned:item?[...current.owned,item]:current.owned};
  tx.set(wallet,next);tx.create(event,{kind,delta,item,student,actor,operation:key,at:FieldValue.serverTimestamp()});
  return {balance:next.balance,replayed:false};
 });
}
export const sampleQr=demoQr(DEMO_QR_SESSION);

const requestKey=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(id);
export async function requestWalletScore(db,actor,student,id,category,points){
 guardWallet(db,student);
 if(actor!==student||!requestKey(id)||!['before','after'].includes(category)||!Number.isSafeInteger(points)||points<1||points>2)throw Error('Invalid synthetic request');
 const wallet=db.doc('sakuraWalletRehearsal/'+student),request=wallet.collection('requests').doc(id),cost=points*5;
 return db.runTransaction(async tx=>{
  const [w,r]=await Promise.all([tx.get(wallet),tx.get(request)]),current=storedWallet(w);
  if(r.exists){const old=r.data();if(old.category!==category||old.points!==points)throw Error('Conflicting request replay');return {replayed:true,status:old.status}}
  if(current.pending!==null||current.balance-current.reserved<cost||current.approved.before+current.approved.after+points>2)throw Error('Insufficient balance or cap');
  tx.set(wallet,{...current,reserved:cost,pending:id});
  tx.create(request,{student,category,points,cost,status:'pending',reviewer:null,reason:'',writeStatus:'not-written',createdAt:FieldValue.serverTimestamp()});
  tx.create(wallet.collection('events').doc('request-'+id),{kind:'request',student,actor,delta:0,reserved:cost,requestId:id,at:FieldValue.serverTimestamp()});
  return {replayed:false,status:'pending'};
 });
}
export async function reviewWalletScore(db,actor,student,id,decision,reason){
 guardWallet(db,student);
 if(actor!==TEACHER||!requestKey(id)||!['approved','rejected'].includes(decision)||typeof reason!=='string'||!reason.trim()||reason.trim().length>200)throw Error('Invalid synthetic review');
 const note=reason.trim(),wallet=db.doc('sakuraWalletRehearsal/'+student),request=wallet.collection('requests').doc(id);
 return db.runTransaction(async tx=>{
  const [w,r]=await Promise.all([tx.get(wallet),tx.get(request)]),current=storedWallet(w);
  if(!r.exists)throw Error('Unknown request');
  const old=r.data();
  if(old.status!=='pending'){if(old.status!==decision||old.reason!==note||old.reviewer!==actor)throw Error('Conflicting review replay');return {replayed:true,status:old.status}}
  if(old.student!==student||current.pending!==id||current.reserved!==old.cost||!['before','after'].includes(old.category)||!Number.isSafeInteger(old.points)||old.points<1||old.points>2||old.cost!==old.points*5||current.approved.before+current.approved.after+old.points>2)throw Error('Invalid stored request');
  const debit=decision==='approved'?old.cost:0;
  const approved={...current.approved,[old.category]:current.approved[old.category]+(decision==='approved'?old.points:0)};
  tx.set(wallet,{...current,balance:current.balance-debit,reserved:0,pending:null,approved});
  tx.update(request,{status:decision,reason:note,reviewer:actor,reviewedAt:FieldValue.serverTimestamp()});
  tx.create(wallet.collection('events').doc('review-'+id),{kind:'review',student,actor,delta:debit===0?0:-debit,requestId:id,decision,reason:note,writeStatus:'not-written',at:FieldValue.serverTimestamp()});
  return {replayed:false,status:decision};
 });
}
