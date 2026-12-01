// Classroom village rehearsal. Synthetic IDs only. No grades, chat, wallet or network.
import {DEMO_IDS} from './qr-merit-rehearsal.ts';
import type {LifeState,RoomTheme,RoomItem,Pet,HouseShape} from './sakura-life.ts';
export type VillageState={shared:string[];hearts:{from:string;to:string}[]};
export const newVillage=():VillageState=>({shared:[],hearts:[]});
function check(id:string){if(!DEMO_IDS.some(x=>x===id))throw Error('Unknown synthetic villager')}
export function setVillageSharing(state:VillageState,actor:string,enabled:boolean):VillageState{
 check(actor);if(typeof enabled!=='boolean')throw Error('Invalid sharing choice');
 return {...state,shared:enabled?[...new Set([...state.shared,actor])]:state.shared.filter(x=>x!==actor)};
}
export function viewVillageHome(village:VillageState,life:LifeState,visitor:string,owner:string):{shape:HouseShape;theme:RoomTheme;slots:(RoomItem|null)[];pet:Pet}|null{
 check(visitor);check(owner);
 if(visitor!==owner&&!village.shared.includes(owner))return null;
 const h=life[owner];if(!h)return null;
 return {shape:h.shape,theme:h.theme,slots:[...h.slots],pet:h.pet};
}
export function sendVillageHeart(state:VillageState,visitor:string,owner:string):VillageState{
 check(visitor);check(owner);
 if(visitor===owner||!state.shared.includes(owner))throw Error('Home is not open to visitors');
 if(state.hearts.some(h=>h.from===visitor&&h.to===owner))return state;
 return {...state,hearts:[...state.hearts,{from:visitor,to:owner}]};
}
export function hasVillageHeart(state:VillageState,visitor:string,owner:string){return state.hearts.some(h=>h.from===visitor&&h.to===owner)}
