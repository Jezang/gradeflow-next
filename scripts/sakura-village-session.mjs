// Local only; operation is bound by a trusted caller to a single verified actor.
export function createVillageSession(operation){
 if(typeof operation!=='function')throw TypeError('Bound operation required');
 let active=true,pending=false,policy=null,gift=null,peer=null;
 const copy=structuredClone;
 const snapshot=()=>copy({active,pending,policy,gift,peer});
 const clear=()=>{policy=null;gift=null;peer=null};
 async function run(action,accept){
  if(!active||pending)throw Error('Session closed or busy');
  pending=true;peer=null;
  try{
   const result=await operation(copy(action));
   if(!active)return {discarded:true};
   accept(result);return {discarded:false,state:snapshot()};
  }catch(e){if(!active)return {discarded:true};clear();throw e}
  finally{pending=false}
 }
 const validatePolicy=p=>{if(!p||!Number.isSafeInteger(p.revision)||p.revision<0||typeof p.visitsEnabled!=='boolean'||![null,'sakura','christmas','halloween','magic'].includes(p.festival))throw Error('Invalid policy');return copy(p)};
 const giftItem=x=>{if(x!==null&&typeof x!=='string')throw Error('Invalid gift');return x};
 return Object.freeze({
  snapshot,close(){active=false;clear()},
  studentRead(){return run({kind:'village-read'},r=>{policy=validatePolicy(r)})},
  teacherRead(){return run({kind:'village-teacher-read'},r=>{policy=validatePolicy(r.policy);gift={item:giftItem(r.giftItem)}})},
  teacherControl(festival,visitsEnabled){if(!policy||typeof visitsEnabled!=='boolean')throw Error('Load policy first');return run({kind:'village-control',revision:policy.revision,festival,visitsEnabled},r=>{policy=validatePolicy(r)})},
  giftRead(){return run({kind:'life-gift-read'},r=>{if(typeof r.claimable!=='boolean')throw Error('Invalid gift');gift={item:giftItem(r.item),claimable:r.claimable}})},
  giftControl(item){return run({kind:'life-gift-control',item:giftItem(item)},r=>{gift={item:giftItem(r.item)}})},
  claim(){if(!gift?.claimable||!gift.item)throw Error('No available gift');return run({kind:'life-gift-claim',item:gift.item},r=>{if(typeof r.replayed!=='boolean')throw Error('Invalid claim');gift={item:gift.item,claimable:false}})},
  visit(owner){return run({kind:'village-visit',owner},r=>{if(!r.home||typeof r.hearted!=='boolean')throw Error('Invalid visit');const {shape,theme,slots,pet}=r.home;peer={owner,home:copy({shape,theme,slots,pet}),hearted:r.hearted}})},
  heart(){if(!peer||peer.hearted)throw Error('Visit required');return run({kind:'village-heart',owner:peer.owner},r=>{if(r.hearted!==true)throw Error('Invalid heart')})},
  leave(){if(pending)throw Error('Operation pending');peer=null}
 });
}
