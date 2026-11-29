export const contactChannels = [
 {key:'line',label:'LINE',placeholder:'https://line.me/ti/p/...'},
 {key:'email',label:'อีเมล',placeholder:'teacher@school.ac.th'},
 {key:'form',label:'Google Form',placeholder:'https://forms.gle/...'},
 {key:'phone',label:'โทรศัพท์',placeholder:'0812345678'},
] as const;
export type Channel = typeof contactChannels[number]['key'];
export type Contact = {name:string;hours:string;line:string;email:string;form:string;phone:string};
export const emptyContact:Contact = {name:'',hours:'',line:'',email:'',form:'',phone:''};
export function validChannel(key:Channel,value:string) {
 if(value==='')return true;
 if(value.length>500)return false;
 switch(key){
 case 'line':return /^https:\/\/(line\.me\/ti\/p\/|lin\.ee\/)[A-Za-z0-9_~.@%+/-]+$/.test(value);
 case 'form':return /^https:\/\/(forms\.gle\/[A-Za-z0-9_-]+|docs\.google\.com\/forms\/d\/(e\/)?[A-Za-z0-9_-]+\/viewform)(\?usp=[A-Za-z0-9_-]+)?$/.test(value);
 case 'email':return value.length<=160&&/^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value);
 case 'phone':return /^\+?[0-9]{7,15}$/.test(value);
 }
}
export function parseContact(value:unknown):Contact|null {
 if(!value||typeof value!=='object')return null;
 const row=value as Record<string,unknown>;
 if(Object.keys(row).length!==6||Object.keys(emptyContact).some(k=>typeof row[k]!=='string'))return null;
 const c=row as Contact;
 if(c.name.length>100||c.hours.length>160||contactChannels.some(({key})=>!validChannel(key,c[key])))return null;
 return {...c};
}
export function contactHref(key:Channel,value:string) {
 if(!value||!validChannel(key,value))return null;
 return key==='phone'?'tel:'+value:key==='email'?'mailto:'+value:value;
}
