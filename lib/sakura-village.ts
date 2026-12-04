// Classroom village rehearsal. Synthetic IDs only. No grades, chat, wallet or network.
import {DEMO_IDS} from './qr-merit-rehearsal.ts';
import type {LifeState,RoomTheme,RoomItem,Pet,HouseShape} from './sakura-life.ts';
export const VILLAGE_FESTIVALS=['sakura','christmas','halloween','magic'] as const;
export type VillageFestivalId=typeof VILLAGE_FESTIVALS[number];
export type VillageState={festival:VillageFestivalId|null;visitsEnabled:boolean;shared:string[];hearts:{from:string;to:string}[]};
export const newVillage=():VillageState=>({festival:null,visitsEnabled:true,shared:[],hearts:[]});
function check(id:string){if(!DEMO_IDS.some(x=>x===id))throw Error('Unknown synthetic villager')}
export function setVillageSharing(state:VillageState,actor:string,enabled:boolean):VillageState{
 check(actor);if(typeof enabled!=='boolean')throw Error('Invalid sharing choice');
 return {...state,shared:enabled?[...new Set([...state.shared,actor])]:state.shared.filter(x=>x!==actor)};
}
export function viewVillageHome(village:VillageState,life:LifeState,visitor:string,owner:string):{shape:HouseShape;theme:RoomTheme;slots:(RoomItem|null)[];pet:Pet}|null{
 check(visitor);check(owner);
 if(visitor!==owner&&(!village.visitsEnabled||!village.shared.includes(owner)))return null;
 const h=life[owner];if(!h)return null;
 return {shape:h.shape,theme:h.theme,slots:[...h.slots],pet:h.pet};
}
export function sendVillageHeart(state:VillageState,visitor:string,owner:string):VillageState{
 check(visitor);check(owner);
 if(visitor===owner||!state.visitsEnabled||!state.shared.includes(owner))throw Error('Home is not open to visitors');
 if(state.hearts.some(h=>h.from===visitor&&h.to===owner))return state;
 return {...state,hearts:[...state.hearts,{from:visitor,to:owner}]};
}
export function hasVillageHeart(state:VillageState,visitor:string,owner:string){return state.hearts.some(h=>h.from===visitor&&h.to===owner)}

export function setVillagePolicy(state:VillageState,actor:string,policy:{festival:VillageFestivalId|null;visitsEnabled:boolean}):VillageState{
 if(actor!=='demo-teacher'||typeof policy.visitsEnabled!=='boolean'||(policy.festival!==null&&!VILLAGE_FESTIVALS.includes(policy.festival)))throw Error('Invalid synthetic teacher policy');
 return {...state,festival:policy.festival,visitsEnabled:policy.visitsEnabled};
}
