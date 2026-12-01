export const THEMES=[
 {id:'sakura',label:'Sakura Light',animal:'cat'},
 {id:'mint',label:'Matcha Calm',animal:'rabbit'},
 {id:'night',label:'Sakura Night',animal:'cat'},
 {id:'forest',label:'Matcha Forest',animal:'rabbit'},
 {id:'lavender',label:'Lavender Dream',animal:'bear'},
 {id:'magic',label:'Magic Academy',animal:'cat'},
] as const;
export type ThemeId=typeof THEMES[number]['id'];
export function readTheme(value:unknown):ThemeId{return THEMES.find(t=>t.id===value)?.id??'sakura'}
export const NAV_GROUPS=[
 {id:'daily',label:'งานประจำ',views:['home','scanner','exam','attendance','timetable','merit','teaching','ranking','tracking','recovery']},
 {id:'school',label:'จัดการโรงเรียน',views:['records','requests','world-manager','score-window','advisor','contact']},
 {id:'tools',label:'เครื่องมือและรายงาน',views:['reports','migration','backup','line']},
 {id:'preferences',label:'ตั้งค่าและข่าวสาร',views:['settings','about']},
] as const;
export function groupForView(view:string){return NAV_GROUPS.find(g=>(g.views as readonly string[]).includes(view))?.id??'daily'}
export function visibleMenu(items:readonly (readonly string[])[],group:string,search:string){
 const term=search.trim().toLowerCase();
 return items.filter(([id,label])=>term?label.toLowerCase().includes(term):groupForView(id)===group);
}