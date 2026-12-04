// Local emulator rehearsal only. Never import from application routes.
import {createHash} from 'node:crypto';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore,FieldValue} from 'firebase-admin/firestore';
import {DEMO_IDS,DEMO_QR_SESSION,checkIn,demoQr} from '../lib/qr-merit-rehearsal.ts';
import {COSTUME_CATALOG,TEACHER} from '../lib/merit-approval-rehearsal.ts';
import {AVATAR_CHOICES,DEFAULT_AVATAR} from '../lib/avatar-studio.ts';
import {newHome,changeLife,HOUSE_CATALOG,ROOM_ITEMS,ROOM_THEMES,PETS} from '../lib/sakura-life.ts';
import {newGardens,changeGarden,SEEDS} from '../lib/sakura-life-garden.ts';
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
export async function applyWalletDemo(db,actor,student,action,authorize){
 // Actors are fixture strings, not authenticated credentials. No external API.
 guardWallet(db,student);if(actor!==student)throw Error('Invalid synthetic actor');
 let key,delta,kind,item=null;
 if(action.kind==='attendance'){
  const [mark]=checkIn(DEMO_QR_SESSION,action.token,student,action.at,[]);
  key='attendance:'+mark.id;delta=mark.status==='present'?5:2;kind='attendance';
 }else if(['costume','furniture','house'].includes(action.kind)){
  const catalog=action.kind==='costume'?COSTUME_CATALOG:action.kind==='furniture'?ROOM_ITEMS:HOUSE_CATALOG;
  const entry=catalog.find(i=>i.id===action.item&&i.cost>0);
  if(!entry)throw Error('Unknown paid item');
  key=action.kind+':'+entry.id;delta=-entry.cost;kind=action.kind;item=entry.id;
 }else throw Error('Unsupported operation');
 const id=createHash('sha256').update(key).digest('hex');
 const wallet=db.doc('sakuraWalletRehearsal/'+student),event=wallet.collection('events').doc(id);
 return db.runTransaction(async tx=>{
  const auditActor=authorize?await authorize(tx):actor;
  const [w,e]=await Promise.all([tx.get(wallet),tx.get(event)]);
  const current=storedWallet(w);
  if(e.exists)return {balance:current.balance,replayed:true};
  if(current.balance+delta<current.reserved||item&&current.owned.includes(item))throw Error('Insufficient balance or duplicate ownership');
  const next={...current,balance:current.balance+delta,owned:item?[...current.owned,item]:current.owned};
  tx.set(wallet,next);tx.create(event,{kind,delta,item,student,actor:auditActor,operation:key,at:FieldValue.serverTimestamp()});
  return {balance:next.balance,replayed:false};
 });
}
export const sampleQr=demoQr(DEMO_QR_SESSION);

const requestKey=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{8,64}$/.test(id);
export async function requestWalletScore(db,actor,student,id,category,points,authorize){
 guardWallet(db,student);
 if(actor!==student||!requestKey(id)||!['before','after'].includes(category)||!Number.isSafeInteger(points)||points<1||points>2)throw Error('Invalid synthetic request');
 const wallet=db.doc('sakuraWalletRehearsal/'+student),request=wallet.collection('requests').doc(id),cost=points*5;
 return db.runTransaction(async tx=>{
  const auditActor=authorize?await authorize(tx):actor;
  const [w,r]=await Promise.all([tx.get(wallet),tx.get(request)]),current=storedWallet(w);
  if(r.exists){const old=r.data();if(old.category!==category||old.points!==points)throw Error('Conflicting request replay');return {replayed:true,status:old.status}}
  if(current.pending!==null||current.balance-current.reserved<cost||current.approved.before+current.approved.after+points>2)throw Error('Insufficient balance or cap');
  tx.set(wallet,{...current,reserved:cost,pending:id});
  tx.create(request,{student,category,points,cost,status:'pending',reviewer:null,reason:'',writeStatus:'not-written',createdAt:FieldValue.serverTimestamp()});
  tx.create(wallet.collection('events').doc('request-'+id),{kind:'request',student,actor:auditActor,delta:0,reserved:cost,requestId:id,at:FieldValue.serverTimestamp()});
  return {replayed:false,status:'pending'};
 });
}
export async function reviewWalletScore(db,actor,student,id,decision,reason,authorize){
 guardWallet(db,student);
 if(actor!==TEACHER||!requestKey(id)||!['approved','rejected'].includes(decision)||typeof reason!=='string'||!reason.trim()||reason.trim().length>200)throw Error('Invalid synthetic review');
 const note=reason.trim(),wallet=db.doc('sakuraWalletRehearsal/'+student),request=wallet.collection('requests').doc(id);
 return db.runTransaction(async tx=>{
  const auditActor=authorize?await authorize(tx):actor;
  const [w,r]=await Promise.all([tx.get(wallet),tx.get(request)]),current=storedWallet(w);
  if(!r.exists)throw Error('Unknown request');
  const old=r.data();
  if(old.status!=='pending'){if(old.status!==decision||old.reason!==note||old.reviewer!==auditActor)throw Error('Conflicting review replay');return {replayed:true,status:old.status}}
  if(old.student!==student||current.pending!==id||current.reserved!==old.cost||!['before','after'].includes(old.category)||!Number.isSafeInteger(old.points)||old.points<1||old.points>2||old.cost!==old.points*5||current.approved.before+current.approved.after+old.points>2)throw Error('Invalid stored request');
  const debit=decision==='approved'?old.cost:0;
  const approved={...current.approved,[old.category]:current.approved[old.category]+(decision==='approved'?old.points:0)};
  tx.set(wallet,{...current,balance:current.balance-debit,reserved:0,pending:null,approved});
  tx.update(request,{status:decision,reason:note,reviewer:auditActor,reviewedAt:FieldValue.serverTimestamp()});
  tx.create(wallet.collection('events').doc('review-'+id),{kind:'review',student,actor:auditActor,delta:debit===0?0:-debit,requestId:id,decision,reason:note,writeStatus:'not-written',at:FieldValue.serverTimestamp()});
  return {replayed:false,status:decision};
 });
}

const COURSE='demo-wallet-course';
const safeUid=uid=>typeof uid==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(uid);
// Test-only server boundary. Verifier supplied by trusted caller, never by an HTTP body.
export async function authorizedWalletOperation(db,verifier,token,student,action){
 return authorizedOperation(db,verifier,token,student,action,false);
}
// Separate, local-only rehearsal boundary. Never import into an application route.
// The dedicated path deliberately cannot award points, review scores, or spend Petals.
const LIFE_ONLY=new Set(['life-read','life-home','life-garden','life-sharing','profile-read','profile-animal','profile-equip','profile-reset','village-read','village-control','village-visit','village-heart','life-gift-control','life-gift-claim','village-teacher-read','life-gift-read','life-inventory-read']);
export async function authorizedLifeRehearsalOperation(db,verifier,token,student,action){
 if(process.env.VERCEL||process.env.VERCEL_ENV||process.env.NODE_ENV==='production'||!action||!LIFE_ONLY.has(action.kind))throw Error('Dedicated local life rehearsal only');
 // Snapshot the request before awaiting identity verification to prevent action mutation.
 return authorizedOperation(db,verifier,token,student,structuredClone(action),true);
}
async function authorizedOperation(db,verifier,token,student,action,lifeOnly){
 guardWallet(db,student);
 if(typeof token!=='string'||!token||token.length>8192||!action||typeof action!=='object')throw Error('Invalid request');
 const identity=await verifier.verifyIdToken(token,true);
 if(!safeUid(identity?.uid))throw Error('Invalid identity');
 const uid=identity.uid,review=['review','life-gift-control','village-control','village-teacher-read'].includes(action.kind);
 if(!lifeOnly&&['village-teacher-read','life-gift-read','life-inventory-read'].includes(action.kind))throw Error('Dedicated life rehearsal only');
 const authorize=async tx=>{
  const course=db.doc('teachingAssignments/'+COURSE);
  const [gate,assignment,roster,record]=await tx.getAll(db.doc('portalConfig/student'),course,course.collection('roster').doc(student),db.doc('students/'+student));
  if(lifeOnly){
   const config=await tx.get(db.doc('sakuraLifeConfig/rehearsal'));
   const c=config.data();
   if(gate.get('enabled')!==false||!c||Object.keys(c).length!==4||c.enabled!==true||c.mode!=='emulator-only'||c.realScoreWrites!==false||c.sgsEnabled!==false)throw Error('Dedicated life gate closed');
  }else if(gate.get('enabled')!==true)throw Error('Inactive scope');
  if(assignment.get('active')!==true||roster.get('active')!==true||roster.get('studentId')!==student||record.get('active')!==true)throw Error('Inactive scope');
  if(review){
   const profile=await tx.get(db.doc('profiles/'+uid));
   if(profile.get('active')!==true||!['teacher','admin','super_admin'].includes(profile.get('role'))||assignment.get('teacherUid')!==uid||identity.email_verified!==true)throw Error('Teacher scope denied');
  }else{
   const [binding,owner]=await tx.getAll(db.doc('studentPortalBindings/'+uid),db.doc('studentPortalOwners/'+student));
   const b=binding.data(),min=b?.minAuthTime??0;
   if(identity.firebase?.sign_in_provider!=='custom'||typeof identity.gradeflowStudentSession!=='string'||!identity.gradeflowStudentSession||!Number.isSafeInteger(identity.auth_time)||!b||b.uid!==uid||b.studentId!==student||b.active!==true||b.credentialVersion!==identity.gradeflowStudentSession||!Number.isSafeInteger(min)||min<0||identity.auth_time<min||owner.get('uid')!==uid||owner.get('studentId')!==student)throw Error('Student scope denied');
  }
  return uid;
 };
 if(action.kind==='life-inventory-read')return db.runTransaction(async tx=>{
  await authorize(tx);
  const owned=storedWallet(await tx.get(db.doc('sakuraWalletRehearsal/'+student))).owned;
  const allowed=catalog=>catalog.filter(x=>x.cost===0||owned.includes(x.id)).map(x=>x.id);
  return {houses:allowed(HOUSE_CATALOG),furniture:allowed(ROOM_ITEMS),costumes:allowed(COSTUME_CATALOG)};
 });
 if(['village-control','village-read','village-visit','village-heart','village-teacher-read'].includes(action.kind))return villageOperation(db,student,action,authorize);
 if(['life-read','life-home','life-garden','life-sharing'].includes(action.kind))return lifeOperation(db,student,action,authorize);
 if(['profile-read','profile-animal','profile-equip','profile-reset'].includes(action.kind))return profileOperation(db,student,action,authorize);
 if(['life-gift-control','life-gift-claim','life-gift-read'].includes(action.kind))return lifeGiftOperation(db,student,action,authorize);
 if(review)return reviewWalletScore(db,TEACHER,student,action.id,action.decision,action.reason,authorize);
 if(action.kind==='request')return requestWalletScore(db,student,student,action.id,action.category,action.points,authorize);
 if(['attendance','costume','furniture','house'].includes(action.kind))return applyWalletDemo(db,student,student,action,authorize);
 throw Error('Unsupported operation');
}

// Local emulator profile storage; it never changes wallet balances or grades.
// Store catalog provenance for each equipped slot, not arbitrary avatar values.
const avatarSlots=Object.keys(DEFAULT_AVATAR).filter(k=>k!=='animal');
export function profileView(snapshot,owned){
 const raw=snapshot.exists?snapshot.data():{revision:0,animal:DEFAULT_AVATAR.animal,slots:{}};
 if(!Number.isSafeInteger(raw.revision)||raw.revision<0||!AVATAR_CHOICES.animal.includes(raw.animal)||!raw.slots||typeof raw.slots!=='object'||Array.isArray(raw.slots))throw Error('Invalid stored profile');
 const config={...DEFAULT_AVATAR,animal:raw.animal};
 for(const [slot,id] of Object.entries(raw.slots)){
  const entry=COSTUME_CATALOG.find(x=>x.id===id);
  if(!avatarSlots.includes(slot)||!entry||!(entry.cost===0||owned.includes(id))||!Object.hasOwn(entry.patch,slot)||!AVATAR_CHOICES[slot].includes(entry.patch[slot]))throw Error('Invalid profile ownership or slot');
  config[slot]=entry.patch[slot];
 }
 return {revision:raw.revision,animal:raw.animal,slots:{...raw.slots},config};
}
async function profileOperation(db,student,action,authorize){
 guardWallet(db,student);
 if(!['profile-read','profile-animal','profile-equip','profile-reset'].includes(action.kind))throw Error('Invalid profile action');
 if(action.kind!=='profile-read'&&(!Number.isSafeInteger(action.revision)||action.revision<0))throw Error('Expected profile revision required');
 if(action.kind==='profile-animal'&&!AVATAR_CHOICES.animal.includes(action.animal))throw Error('Unknown animal');
 const profile=db.doc('sakuraProfileRehearsal/'+student),wallet=db.doc('sakuraWalletRehearsal/'+student);
 return db.runTransaction(async tx=>{
  const actor=await authorize(tx);
  const [w,p]=await tx.getAll(wallet,profile),owned=storedWallet(w).owned,current=profileView(p,owned);
  if(action.kind==='profile-read')return current;
  if(action.revision!==current.revision)throw Error('Stale profile revision');
  let animal=current.animal,slots={...current.slots};
  if(action.kind==='profile-animal')animal=action.animal;
  if(action.kind==='profile-reset'){animal=DEFAULT_AVATAR.animal;slots={}}
  if(action.kind==='profile-equip'){
   const item=COSTUME_CATALOG.find(x=>x.id===action.item);
   if(!item||!(item.cost===0||owned.includes(item.id)))throw Error('Costume not owned');
   for(const slot of Object.keys(item.patch))slots[slot]=item.id;
  }
  if(animal===current.animal&&JSON.stringify(slots)===JSON.stringify(current.slots))return current;
  const revision=current.revision+1;
  if(!Number.isSafeInteger(revision))throw Error('Profile revision limit');
  const next={revision,animal,slots};
  const view=profileView({exists:true,data:()=>next},owned);
  tx.set(profile,{...next,updatedBy:actor,updatedAt:FieldValue.serverTimestamp()});
  return view;
 });
}

// Private life record; paid or gifted decor is derived from the same wallet ledger.
export function lifeView(snapshot,student,owned=[]){
 const raw=snapshot.exists?snapshot.data():{revision:0,home:newHome(),garden:newGardens()[student],shared:false};
 const {revision,home:h,garden:g,shared}=raw;
 if(!Number.isSafeInteger(revision)||revision<0||typeof shared!=='boolean'||!h||!g)throw Error('Invalid life record');
 if(!HOUSE_CATALOG.some(x=>x.id===h.shape&&(x.cost===0||owned.includes(x.id)))||!ROOM_THEMES.includes(h.theme)||!PETS.includes(h.pet)||!Array.isArray(h.slots)||h.slots.length!==6||h.slots.some(x=>x!==null&&!ROOM_ITEMS.some(i=>i.id===x&&(i.cost===0||owned.includes(i.id))))||new Set(h.slots.filter(x=>x!==null)).size!==h.slots.filter(x=>x!==null).length)throw Error('Invalid or unowned home');
 if(!['full','clean','happy','rest'].every(k=>[60,80,100].includes(h[k])))throw Error('Invalid pet meters');
 const seed=x=>SEEDS.some(s=>s.id===x);
 if(!Array.isArray(g.plots)||g.plots.length!==3||g.plots.some(x=>x!==null&&(!x||!seed(x.seed)||![0,1,2,3].includes(x.growth)))||!Array.isArray(g.collection)||g.collection.some(x=>!seed(x))||new Set(g.collection).size!==g.collection.length)throw Error('Invalid garden');
 return {revision,home:{shape:h.shape,theme:h.theme,slots:[...h.slots],pet:h.pet,full:h.full,clean:h.clean,happy:h.happy,rest:h.rest},garden:{plots:g.plots.map(x=>x===null?null:{seed:x.seed,growth:x.growth}),collection:[...g.collection]},shared};
}
async function lifeOperation(db,student,action,authorize){
 guardWallet(db,student);
 if(action.kind!=='life-read'&&(!Number.isSafeInteger(action.revision)||action.revision<0))throw Error('Expected life revision required');
 const ref=db.doc('sakuraLifeRehearsal/'+student);
 return db.runTransaction(async tx=>{
  const actor=await authorize(tx),[snapshot,w]=await tx.getAll(ref,db.doc('sakuraWalletRehearsal/'+student)),owned=storedWallet(w).owned,current=lifeView(snapshot,student,owned);
  if(action.kind==='life-read')return current;
  if(action.revision!==current.revision)throw Error('Stale life revision');
  const next={...current};
  if(action.kind==='life-home')next.home=changeLife({[student]:current.home},student,action.change,owned)[student];
  else if(action.kind==='life-garden')next.garden=changeGarden({[student]:current.garden},student,action.change)[student];
  else if(action.kind==='life-sharing'){if(typeof action.enabled!=='boolean')throw Error('Explicit consent required');next.shared=action.enabled}
  else throw Error('Unknown life action');
  if(JSON.stringify(next)===JSON.stringify(current))return current;
  next.revision++;
  const view=lifeView({exists:true,data:()=>next},student,owned);
  tx.set(ref,{...view,updatedBy:actor,updatedAt:FieldValue.serverTimestamp()});
  return view;
 });
}

// Fixed classroom fixture, teacher controls are authorized in the same transaction.
async function lifeGiftOperation(db,student,action,authorize){
 guardWallet(db,student);
 const item=action.item;
 if(action.kind!=='life-gift-read'&&item!==null&&!ROOM_ITEMS.some(x=>x.id===item&&x.cost>0))throw Error('Unknown premium furniture gift');
 const policy=db.doc('sakuraLifeGiftRehearsal/'+COURSE);
 return db.runTransaction(async tx=>{
  const actor=await authorize(tx);
  const config=await tx.get(policy);
  if(action.kind==='life-gift-read'){
   const available=config.exists?config.get('item'):null;
   if(available!==null&&!ROOM_ITEMS.some(x=>x.id===available&&x.cost>0))throw Error('Invalid gift policy');
   const wallet=storedWallet(await tx.get(db.doc('sakuraWalletRehearsal/'+student)));
   return {item:available,claimable:available!==null&&!wallet.owned.includes(available)};
  }
  if(action.kind==='life-gift-control'){
   if(config.exists&&config.get('item')===item)return {item,replayed:true};
   tx.set(policy,{item,updatedBy:actor,updatedAt:FieldValue.serverTimestamp()});
   return {item,replayed:false};
  }
  if(item===null)throw Error('Gift item required');
  const operation='furniture-gift:'+item,id=createHash('sha256').update(operation).digest('hex');
  const wallet=db.doc('sakuraWalletRehearsal/'+student),event=wallet.collection('events').doc(id);
  const [w,e]=await tx.getAll(wallet,event),current=storedWallet(w);
  if(e.exists){if(!current.owned.includes(item)||e.get('operation')!==operation)throw Error('Gift ledger mismatch');return {balance:current.balance,replayed:true}}
  if(!config.exists||config.get('item')!==item||current.owned.includes(item))throw Error('Gift unavailable or already owned');
  const next={...current,owned:[...current.owned,item]};
  tx.set(wallet,next);tx.create(event,{kind:'furniture-gift',delta:0,item,student,actor,operation,at:FieldValue.serverTimestamp()});
  return {balance:next.balance,replayed:false};
 });
}

// One fixed synthetic classroom. No listing of private homes, names, balances or scores.
const FESTIVALS=['sakura','christmas','halloween','magic'];
function villagePolicy(snapshot){
 const raw=snapshot.exists?snapshot.data():{revision:0,festival:null,visitsEnabled:true};
 if(!Number.isSafeInteger(raw.revision)||raw.revision<0||typeof raw.visitsEnabled!=='boolean'||(raw.festival!==null&&!FESTIVALS.includes(raw.festival)))throw Error('Invalid village policy');
 return {revision:raw.revision,festival:raw.festival,visitsEnabled:raw.visitsEnabled};
}
async function villageOperation(db,student,action,authorize){
 guardWallet(db,student);
 const peerAction=action.kind==='village-visit'||action.kind==='village-heart';
 if(peerAction){guardWallet(db,action.owner);if(action.owner===student)throw Error('Self visit denied')}
 const policy=db.doc('sakuraVillageRehearsal/'+COURSE),course=db.doc('teachingAssignments/'+COURSE);
 return db.runTransaction(async tx=>{
  const actor=await authorize(tx),current=villagePolicy(await tx.get(policy));
  if(action.kind==='village-control'){
   if(!Number.isSafeInteger(action.revision)||action.revision!==current.revision||typeof action.visitsEnabled!=='boolean'||(action.festival!==null&&!FESTIVALS.includes(action.festival)))throw Error('Invalid or stale village policy');
   if(action.festival===current.festival&&action.visitsEnabled===current.visitsEnabled)return current;
   const next={revision:current.revision+1,festival:action.festival,visitsEnabled:action.visitsEnabled};
   if(!Number.isSafeInteger(next.revision))throw Error('Village revision limit');
   tx.set(policy,{...next,updatedBy:actor,updatedAt:FieldValue.serverTimestamp()});return next;
  }
  if(action.kind==='village-read')return current;
  if(action.kind==='village-teacher-read'){
   const gift=await tx.get(db.doc('sakuraLifeGiftRehearsal/'+COURSE));
   const giftItem=gift.exists?gift.get('item'):null;
   if(giftItem!==null&&!ROOM_ITEMS.some(x=>x.id===giftItem&&x.cost>0))throw Error('Invalid gift policy');
   return {policy:current,giftItem};
  }
  if(!current.visitsEnabled)throw Error('Village visits closed');
  const owner=action.owner;
  const heart=policy.collection('hearts').doc(student+'_'+owner);
  const [roster,record,life,wallet,existingHeart]=await tx.getAll(course.collection('roster').doc(owner),db.doc('students/'+owner),db.doc('sakuraLifeRehearsal/'+owner),db.doc('sakuraWalletRehearsal/'+owner),heart);
  if(roster.get('active')!==true||roster.get('studentId')!==owner||record.get('active')!==true||!life.exists||life.get('shared')!==true)throw Error('Home unavailable');
  const view=lifeView(life,owner,storedWallet(wallet).owned);
  if(existingHeart.exists&&(existingHeart.get('from')!==student||existingHeart.get('to')!==owner))throw Error('Invalid heart record');
  if(action.kind==='village-heart'){
   if(existingHeart.exists)return {hearted:true,replayed:true};
   tx.create(heart,{from:student,to:owner,actor,at:FieldValue.serverTimestamp()});
   return {hearted:true,replayed:false};
  }
  const {shape,theme,slots,pet}=view.home;
  return {home:{shape,theme,slots,pet},hearted:existingHeart.exists};
 });
}
