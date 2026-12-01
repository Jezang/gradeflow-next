// Local emulator rehearsal only. Never import from application routes.
import {createHash} from 'node:crypto';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {DEMO_IDS,DEMO_QR_SESSION,checkIn,demoQr} from '../lib/qr-merit-rehearsal.ts';
import {COSTUME_CATALOG} from '../lib/merit-approval-rehearsal.ts';
export function openWalletEmulator(project){
 const m=/^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
 if(!m||Number(m[2])<1||Number(m[2])>65535||!/^demo-gf-wallet-[a-f0-9]{8}$/.test(project)||process.env.VERCEL==='1')throw Error('Local synthetic emulator required');
 const app=initializeApp({projectId:project},project),db=getFirestore(app);
 return {db,close:async()=>{await db.terminate();await deleteApp(app)}};
}
export async function applyWalletDemo(db,actor,student,action){
 // Actors are fixture strings, not authenticated credentials. No external API.
 if(!/^demo-gf-wallet-[a-f0-9]{8}$/.test(db.projectId)||!DEMO_IDS.includes(student)||actor!==student)throw Error('Invalid synthetic actor or project');
 const m=/^(127\.0\.0\.1|localhost):(\d{1,5})$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
 if(!m||Number(m[2])<1||Number(m[2])>65535||process.env.VERCEL==='1')throw Error('Local emulator required');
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
  const current=w.exists?w.data():{balance:0,owned:[]};
  if(!Number.isSafeInteger(current.balance)||current.balance<0||!Array.isArray(current.owned))throw Error('Invalid stored wallet');
  if(e.exists)return {balance:current.balance,replayed:true};
  if(current.balance+delta<0||item&&current.owned.includes(item))throw Error('Insufficient balance or duplicate ownership');
  const next={balance:current.balance+delta,owned:item?[...current.owned,item]:current.owned};
  tx.set(wallet,next);tx.create(event,{kind,delta,item,student,actor,operation:key});
  return {balance:next.balance,replayed:false};
 });
}
export const sampleQr=demoQr(DEMO_QR_SESSION);
