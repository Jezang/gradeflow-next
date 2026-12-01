import {AVATAR_CHOICES,DEFAULT_AVATAR,parseAvatar,type AvatarConfig} from './avatar-studio.ts';
import type {DailyClaim} from './sakura-quests.ts';
export type AvatarField=keyof AvatarConfig;
export type Item={id:string;field:AvatarField;value:string;price:number};
export const SHOP_ITEMS:readonly Item[]=Object.entries(AVATAR_CHOICES).flatMap(([field,values])=>(values as readonly string[]).filter(value=>value!==DEFAULT_AVATAR[field as AvatarField]&&value!=='none').map(value=>({id:field+':'+value,field:field as AvatarField,value,price:value==='wizard'||value==='magic'||value==='wand'?80:field==='pet'?60:field==='animal'?40:30})));
export const DEMO_MISSIONS=[{id:'practice',label:'ทดลองฝึกทบทวนบทเรียน',coin:40,xp:25},{id:'revision',label:'ทดลองแก้ไขงานตามคำแนะนำ',coin:60,xp:40},{id:'reflection',label:'ทดลองสะท้อนการเรียนรู้',coin:30,xp:20}] as const;
export type WorldState={coin:number;xp:number;owned:string[];claimed:string[];dailyClaims:DailyClaim[];avatar:AvatarConfig;garden:{house:string;decoration:string}};
export function newWorld():WorldState{return {coin:100,xp:0,owned:[],claimed:[],dailyClaims:[],avatar:{...DEFAULT_AVATAR},garden:{house:'none',decoration:'none'}}}
export function worldLevel(xp:number){return 1+Math.floor(Math.max(0,xp)/100)}
export function claimDemoMission(state:WorldState,id:string):WorldState{
 const mission=DEMO_MISSIONS.find(x=>x.id===id);if(!mission||state.claimed.includes(id))return state;
 return {...state,coin:state.coin+mission.coin,xp:state.xp+mission.xp,claimed:[...state.claimed,id]};
}
export function buyDemoItem(state:WorldState,id:string):WorldState{
 const item=SHOP_ITEMS.find(x=>x.id===id);if(!item||state.owned.includes(id)||state.coin<item.price)return state;
 return {...state,coin:state.coin-item.price,owned:[...state.owned,id]};
}
export function canEquip(state:WorldState,field:AvatarField,value:string,teacher=false){
 if(!(AVATAR_CHOICES[field] as readonly string[]).includes(value))return false;
 return teacher||value===DEFAULT_AVATAR[field]||value==='none'||state.owned.includes(field+':'+value);
}
export function equipDemo(state:WorldState,field:AvatarField,value:string,teacher=false):WorldState{
 if(!canEquip(state,field,value,teacher))return state;
 return {...state,avatar:parseAvatar({...state.avatar,[field]:value})};
}
