export const SHARE_FORMATS={story:{width:1080,height:1920},post:{width:1080,height:1080}} as const;
export type ShareFormat=keyof typeof SHARE_FORMATS;
export type ShareKind='avatar'|'garden'|'champions'|'life';
export const SHARE_TITLES={avatar:'My Sakura Avatar',garden:'My Sakura Garden',champions:'Sakura Champions',life:'My Sakura Life'} as const;
export const SHARE_CAPTIONS={avatar:'Make it your own',garden:'Every little step helps us grow',champions:'Celebrate every effort',life:'A little home, a little happiness'} as const;
export function shareSpec(kind:ShareKind,format:ShareFormat){
 if(!Object.hasOwn(SHARE_FORMATS,format)||!Object.hasOwn(SHARE_TITLES,kind))throw Error('รูปแบบภาพไม่ถูกต้อง');
 return {...SHARE_FORMATS[format],title:SHARE_TITLES[kind],caption:SHARE_CAPTIONS[kind],filename:'sakura-'+kind+'-'+format+'.png',footer:'GradeFlow · Sakura Evolution · DEMO'};
}
