export const AVATAR_CHOICES={
 animal:['cat','rabbit','bear','panda'],
 hat:['none','flower','wizard','crown','beret'],
 outfit:['mint','rose','lavender','wizard','uniform','hoodie','royal'],
 accessory:['none','star','book','wand'],
 background:['sakura','forest','lavender','magic'],
 frame:['none','rose','gold','moon'],
 pet:['none','cloud','star','slime']
} as const;
export type AvatarConfig={ [K in keyof typeof AVATAR_CHOICES]:typeof AVATAR_CHOICES[K][number] };
export const DEFAULT_AVATAR:AvatarConfig={animal:'cat',hat:'flower',outfit:'rose',accessory:'none',background:'sakura',frame:'none',pet:'none'};
export function parseAvatar(value:unknown):AvatarConfig{
 if(!value||typeof value!=='object'||Array.isArray(value))return {...DEFAULT_AVATAR};
 const input=value as Record<string,unknown>,out={...DEFAULT_AVATAR};
 for(const k of Object.keys(AVATAR_CHOICES) as (keyof AvatarConfig)[]){
  const options:readonly string[]=AVATAR_CHOICES[k],v=input[k];
  if(typeof v==='string'&&options.includes(v))Object.defineProperty(out,k,{value:v,enumerable:true,writable:true,configurable:true});
 }
 return out;
}
