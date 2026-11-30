export type ViewingWindow={opensAt:number;closesAt:number};
export const viewingWindowPath='portalConfig/studentScoreWindow';
const maxDuration=31*86400000;
export function parseViewingWindow(value:unknown):ViewingWindow|null {
 if(!value||typeof value!=='object')return null;
 const {opensAt,closesAt}=value as Partial<ViewingWindow>;
 if(typeof opensAt!=='number'||typeof closesAt!=='number'||!Number.isSafeInteger(opensAt)||!Number.isSafeInteger(closesAt)||opensAt<0||closesAt<=opensAt||closesAt-opensAt>maxDuration||closesAt>253402300799999)return null;
 return {opensAt,closesAt};
}
export function viewingWindowStatus(value:unknown,now:number){
 const window=parseViewingWindow(value);
 if(!window)return {state:'closed' as const,opensAt:null,closesAt:null};
 return {...window,state:now<window.opensAt?'scheduled' as const:now>=window.closesAt?'closed' as const:'open' as const};
}
