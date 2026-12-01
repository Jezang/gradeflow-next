// Pure, in-memory teacher approval rehearsal. Never writes grades or balances to storage.
import {DEMO_IDS,DEMO_QR_SESSION,checkIn,previewWallet,previewExchange,type DemoCheckin} from './qr-merit-rehearsal.ts';
import {DEFAULT_AVATAR,AVATAR_CHOICES,type AvatarConfig} from './avatar-studio.ts';
import {HOUSE_CATALOG,ROOM_ITEMS,newLife,changeLife,type LifeState,type LifeAction} from './sakura-life.ts';
export type MeritCategory='before'|'after';
export type RequestStatus='pending'|'approved'|'rejected';
export type MeritPolicy={rate:number;cap:number;before:number;after:number};
export type MeritRequest={id:string;student:string;category:MeritCategory;points:number;cost:number;status:RequestStatus;reason:string;reviewer:string|null};
export type MeritState={policy:MeritPolicy;requests:MeritRequest[];nextId:number; purchases:CostumePurchase[]; furniturePurchases:CostumePurchase[]; furnitureGift:string|null; furnitureGifts:{student:string;item:string}[]; housePurchases:CostumePurchase[]; life:LifeState; outfits:Record<string,AvatarConfig>; events:DemoEvent[]; eventClaims:DemoEventClaim[]; nextEventId:number; attendance:DemoCheckin[]; opening:'fixture'|'zero'};
const balances:Readonly<Record<string,number>>={'demo-1':12,'demo-2':7,'demo-3':5};
export const TEACHER='demo-teacher';
export const DEFAULT_MERIT_POLICY:MeritPolicy={rate:5,cap:2,before:2,after:2};
export function validMeritPolicy(p:MeritPolicy){
 return [p.rate,p.cap,p.before,p.after].every(Number.isSafeInteger)&&p.rate>=1&&p.rate<=1000&&p.cap>=0&&p.cap<=10&&p.before>=0&&p.before<=10&&p.after>=0&&p.after<=10;
}
export function newMeritState(policy=DEFAULT_MERIT_POLICY,opening:'fixture'|'zero'='fixture'):MeritState{
 if(!validMeritPolicy(policy)||!['fixture','zero'].includes(opening))throw Error('Invalid policy or opening balance');
 return {policy:{...policy},requests:[],nextId:1,purchases:[],furniturePurchases:[],furnitureGift:null,furnitureGifts:[],housePurchases:[],life:newLife(),outfits:{},events:[],eventClaims:[],nextEventId:1,attendance:[],opening};
}
export function walletSummary(state:MeritState,student:string){
 if(!DEMO_IDS.some(id=>id===student))throw Error('Unknown demo student');
 const approved=state.requests.filter(r=>r.student===student&&r.status==='approved');
 const spent=approved.reduce((n,r)=>n+r.cost,0)+state.purchases.filter(r=>r.student===student).reduce((n,r)=>n+r.cost,0)+state.furniturePurchases.filter(r=>r.student===student).reduce((n,r)=>n+r.cost,0)+state.housePurchases.filter(r=>r.student===student).reduce((n,r)=>n+r.cost,0);
 const before=approved.filter(r=>r.category==='before').reduce((n,r)=>n+r.points,0);
 const after=approved.filter(r=>r.category==='after').reduce((n,r)=>n+r.points,0);
 return {balance:(state.opening==='fixture'?balances[student]:0)+attendanceCredit(state,student).balance-spent,spent,before,after,total:before+after};
}
function eligibility(state:MeritState,student:string,category:MeritCategory,points:number){
 if(!['before','after'].includes(category)||!validMeritPolicy(state.policy))throw Error('Invalid category or policy');
 const w=walletSummary(state,student),p=state.policy;
 return previewExchange(w.balance,points,p.rate,Math.max(0,p.cap-w.total),Math.max(0,p[category]-w[category]));
}
export function requestMerit(state:MeritState,student:string,category:MeritCategory,points:number):MeritState{
 if(state.requests.length>=100||state.requests.some(r=>r.student===student&&r.status==='pending'))throw Error('Existing pending request or demo limit');
 const result=eligibility(state,student,category,points);
 if(result.status!=='pending-teacher-review'||result.cost===null)throw Error('Insufficient balance or cap');
 const request:MeritRequest={id:'demo-request-'+state.nextId,student,category,points,cost:result.cost,status:'pending',reason:'',reviewer:null};
 return {...state,nextId:state.nextId+1,requests:[...state.requests,request]};
}
export function updateMeritPolicy(state:MeritState,policy:MeritPolicy,actor:string):MeritState{
 if(actor!==TEACHER||!validMeritPolicy(policy))throw Error('Invalid demo policy change');
 if(DEMO_IDS.some(id=>{const w=walletSummary(state,id);return w.total>policy.cap||w.before>policy.before||w.after>policy.after}))throw Error('Policy below already approved points');
 return {...state,policy:{...policy}};
}
export function decideMerit(state:MeritState,id:string,decision:'approved'|'rejected',reason:string,actor:string):MeritState{
 const request=state.requests.find(r=>r.id===id),note=reason.trim();
 if(actor!==TEACHER||!request||request.status!=='pending'||!['approved','rejected'].includes(decision)||!note||note.length>200)throw Error('Invalid demo review');
 if(decision==='approved'){
  const result=eligibility(state,request.student,request.category,request.points);
  if(result.status!=='pending-teacher-review'||result.cost!==request.cost)throw Error('Request is no longer eligible at current policy');
 }
 return {...state,requests:state.requests.map(r=>r.id===id?{...r,status:decision,reason:note,reviewer:actor}:r)};
}

export const COSTUME_CATALOG=[
 {id:'starter-sakura',name:'Sakura Starter',collection:'Starter',cost:0,patch:{hat:'flower',outfit:'rose',accessory:'none',background:'sakura',frame:'none',pet:'none'}},
 {id:'starter-matcha',name:'Matcha Starter',collection:'Starter',cost:0,patch:{hat:'none',outfit:'mint',accessory:'none',background:'forest',frame:'none',pet:'none'}},
 {id:'starter-lavender',name:'Lavender Starter',collection:'Starter',cost:0,patch:{hat:'none',outfit:'lavender',accessory:'none',background:'lavender',frame:'none',pet:'none'}},
 {id:'starter-school',name:'School Day',collection:'Starter',cost:0,patch:{hat:'none',outfit:'uniform',accessory:'book',background:'sakura',frame:'none',pet:'none'}},
 {id:'christmas-cozy',name:'Christmas Cozy',collection:'Christmas',cost:0,patch:{hat:'none',outfit:'mint',accessory:'none',background:'forest',frame:'none',pet:'cloud'}},
 {id:'halloween-pastel',name:'Halloween Pastel',collection:'Halloween',cost:0,patch:{hat:'none',outfit:'lavender',accessory:'none',background:'lavender',frame:'none',pet:'slime'}},
 {id:'christmas-starlight',name:'Christmas Starlight',collection:'Christmas',cost:6,patch:{hat:'beret',outfit:'hoodie',accessory:'star',background:'forest',frame:'gold',pet:'star'}},
 {id:'halloween-moon',name:'Halloween Moon Witch',collection:'Halloween',cost:6,patch:{hat:'wizard',outfit:'wizard',accessory:'wand',background:'magic',frame:'moon',pet:'slime'}},
 {id:'sakura-beret',name:'Sakura Beret',collection:'Sakura',cost:3,patch:{hat:'beret'}},
 {id:'mint-hoodie',name:'Matcha Hoodie',collection:'Sakura',cost:4,patch:{outfit:'hoodie'}},
 {id:'magic-academy',name:'Magic Academy',collection:'Magic',cost:8,patch:{hat:'wizard',outfit:'wizard',accessory:'wand',background:'magic',frame:'moon'}},
 {id:'champion-royal',name:'Champion Royal',collection:'Champion',cost:10,patch:{hat:'crown',outfit:'royal',frame:'gold'}},
 {id:'star-buddy',name:'Star Buddy',collection:'Accessories',cost:3,patch:{pet:'star'}},
 {id:'sakura-frame',name:'Sakura Frame',collection:'Accessories',cost:2,patch:{frame:'rose'}}
] as const satisfies readonly {id:string;name:string;collection:string;cost:number;patch:Partial<AvatarConfig>}[];
export type CostumePurchase={student:string;item:string;cost:number};
export function costumeSummary(state:MeritState,student:string){
 const wallet=walletSummary(state,student);
 const reserved=state.requests.filter(r=>r.student===student&&r.status==='pending').reduce((n,r)=>n+r.cost,0);
 const owned=[...new Set<string>([...COSTUME_CATALOG.filter(i=>i.cost===0).map(i=>i.id),...state.purchases.filter(p=>p.student===student).map(p=>p.item),...state.eventClaims.filter(p=>p.student===student).map(p=>p.item)])];
 return {balance:wallet.balance,reserved,available:Math.max(0,wallet.balance-reserved),owned,config:{...(state.outfits[student]??DEFAULT_AVATAR)}};
}
export function purchaseCostume(state:MeritState,student:string,itemId:string):MeritState{
 const item=COSTUME_CATALOG.find(i=>i.id===itemId),w=costumeSummary(state,student);
 if(!item||w.owned.includes(itemId)||item.cost>w.available)throw Error('Unknown item, already owned, or insufficient unreserved petals');
 return {...state,purchases:[...state.purchases,{student,item:item.id,cost:item.cost}]};
}
export function equipCostume(state:MeritState,student:string,itemId:string):MeritState{
 const w=costumeSummary(state,student),item=COSTUME_CATALOG.find(i=>i.id===itemId);
 if(!item||!w.owned.includes(itemId))throw Error('Costume not owned');
 return {...state,outfits:{...state.outfits,[student]:{...w.config,...item.patch}}};
}
export function resetCostume(state:MeritState,student:string):MeritState{
 costumeSummary(state,student);
 return {...state,outfits:{...state.outfits,[student]:{...DEFAULT_AVATAR}}};
}

export function chooseProfileAnimal(state:MeritState,student:string,animal:AvatarConfig['animal']):MeritState{
 const w=costumeSummary(state,student);
 if(!AVATAR_CHOICES.animal.includes(animal))throw Error('Unknown avatar animal');
 return {...state,outfits:{...state.outfits,[student]:{...w.config,animal}}};
}
// Derive the decorative public card from the current wardrobe, never from grades or personal information.
export function profilePreview(state:MeritState,student:string){
 const w=costumeSummary(state,student);
 return {config:{...w.config},ownedCount:w.owned.length,hasRoyalCostume:w.owned.includes('champion-royal'),writeStatus:'not-written' as const};
}

export type DemoEvent={id:string;title:string;opens:string;closes:string;item:string;enabled:boolean};
export type DemoEventClaim={event:string;student:string;item:string;day:string};
function validEventDay(day:string){
 return /^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day+'T00:00:00Z'))&&new Date(day+'T00:00:00Z').toISOString().slice(0,10)===day;
}
export function eventStatus(event:DemoEvent,day:string){
 if(!validEventDay(day))throw Error('Invalid demo date');
 return !event.enabled?'paused':day<event.opens?'upcoming':day>event.closes?'ended':'open';
}
export function createDemoEvent(state:MeritState,input:Omit<DemoEvent,'id'|'enabled'>,actor:string):MeritState{
 const title=input.title.trim(),item=COSTUME_CATALOG.find(i=>i.id===input.item&&i.cost>0);
 if(actor!==TEACHER||!title||title.length>80||!item||!validEventDay(input.opens)||!validEventDay(input.closes)||input.opens>input.closes||state.events.length>=20)throw Error('Invalid demo event');
 const event:DemoEvent={id:'demo-event-'+state.nextEventId,title,opens:input.opens,closes:input.closes,item:item.id,enabled:true};
 return {...state,events:[...state.events,event],nextEventId:state.nextEventId+1};
}
export function setDemoEventEnabled(state:MeritState,id:string,enabled:boolean,actor:string):MeritState{
 if(actor!==TEACHER||typeof enabled!=='boolean'||!state.events.some(e=>e.id===id))throw Error('Invalid demo event control');
 return {...state,events:state.events.map(e=>e.id===id?{...e,enabled}:e)};
}
export function claimDemoEvent(state:MeritState,eventId:string,student:string,day:string):MeritState{
 const wallet=costumeSummary(state,student),event=state.events.find(e=>e.id===eventId);
 if(!event||eventStatus(event,day)!=='open'||wallet.owned.includes(event.item)||state.eventClaims.some(c=>c.event===eventId&&c.student===student))throw Error('Event unavailable or reward already owned');
 return {...state,eventClaims:[...state.eventClaims,{event:event.id,student,item:event.item,day}]};
}

export function attendanceCredit(state:MeritState,student:string){
 return previewWallet(student,state.attendance,5,2);
}
export function recordMeritCheckin(state:MeritState,token:string,student:string,at:number):MeritState{
 const attendance=checkIn(DEMO_QR_SESSION,token,student,at,state.attendance);
 return {...state,attendance};
}

export function furnitureSummary(state:MeritState,student:string){
 const wallet=costumeSummary(state,student);
 const owned=[...ROOM_ITEMS.filter(i=>i.cost===0).map(i=>i.id),...state.furniturePurchases.filter(p=>p.student===student).map(p=>p.item),...state.furnitureGifts.filter(p=>p.student===student).map(p=>p.item)];
 return {balance:wallet.balance,reserved:wallet.reserved,available:wallet.available,owned};
}
export function purchaseFurniture(state:MeritState,student:string,itemId:string):MeritState{
 const item=ROOM_ITEMS.find(i=>i.id===itemId),w=furnitureSummary(state,student);
 if(!item||w.owned.includes(itemId)||item.cost>w.available)throw Error('Furniture not available or insufficient unreserved Petals');
 return {...state,furniturePurchases:[...state.furniturePurchases,{student,item:item.id,cost:item.cost}]};
}
export function changeMeritLife(state:MeritState,student:string,action:LifeAction):MeritState{
 const owned=[...furnitureSummary(state,student).owned,...houseSummary(state,student).owned];
 return {...state,life:changeLife(state.life,student,action,owned)};
}

export function houseSummary(state:MeritState,student:string){
 const wallet=costumeSummary(state,student);
 return {...wallet,owned:[...HOUSE_CATALOG.filter(i=>i.cost===0).map(i=>i.id),...state.housePurchases.filter(p=>p.student===student).map(p=>p.item)]};
}
export function purchaseHouse(state:MeritState,student:string,id:string):MeritState{
 const item=HOUSE_CATALOG.find(i=>i.id===id),w=houseSummary(state,student);
 if(!item||w.owned.includes(id)||item.cost>w.available)throw Error('House not available or insufficient unreserved Petals');
 return {...state,housePurchases:[...state.housePurchases,{student,item:item.id,cost:item.cost}]};
}

export function setFurnitureGift(state:MeritState,actor:string,item:string|null):MeritState{
 if(actor!==TEACHER||(item!==null&&!ROOM_ITEMS.some(x=>x.id===item&&x.cost>0)))throw Error('Invalid synthetic gift policy');
 return {...state,furnitureGift:item};
}
export function claimFurnitureGift(state:MeritState,student:string):MeritState{
 const item=state.furnitureGift,w=furnitureSummary(state,student);
 if(!item||!ROOM_ITEMS.some(x=>x.id===item&&x.cost>0)||w.owned.includes(item))throw Error('Gift unavailable or already owned');
 return {...state,furnitureGifts:[...state.furnitureGifts,{student,item}]};
}
