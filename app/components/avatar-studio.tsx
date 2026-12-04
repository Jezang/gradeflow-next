'use client';
import {useState} from 'react';
import {SakuraAnimalAvatar} from '../workspace/sakura-animals';
import {AVATAR_CHOICES,DEFAULT_AVATAR,parseAvatar,type AvatarConfig} from '../../lib/avatar-studio';
const labels:Record<string,string>={cat:'แมว',rabbit:'กระต่าย',bear:'หมี',panda:'แพนด้า',none:'ไม่ใส่',flower:'ดอกซากุระ',wizard:'นักเวท',uniform:'ชุดนักเรียน',hoodie:'เสื้อฮู้ด',royal:'ชุดราชวงศ์',crown:'มงกุฎ',beret:'หมวกเบเรต์',mint:'มิ้นต์',rose:'ชมพู',lavender:'ลาเวนเดอร์',star:'ดาว',book:'หนังสือ',wand:'ไม้กายสิทธิ์',sakura:'สวนซากุระ',forest:'ป่ามัทฉะ',magic:'Magic Academy',gold:'ทอง',moon:'พระจันทร์',cloud:'เมฆ',slime:'สไลม์'};
const fields={animal:'ตัวละคร',hat:'หมวก',outfit:'ชุด',accessory:'เครื่องประดับ',background:'ฉากหลัง',frame:'กรอบ',pet:'สัตว์เลี้ยง'} as const;
const backgrounds={sakura:'#f8dce7',forest:'#dce8ce',lavender:'#e7dff8',magic:'#ddd1ee'};
const clothes={rose:'#e6a6bf',mint:'#9cc6ad',lavender:'#b9a3dd',wizard:'#745b99',uniform:'#faf5e9',hoodie:'#81b6a8',royal:'#bb779d'};
const frames={none:'transparent',rose:'#d78cab',gold:'#c69b55',moon:'#9d8dcb'};
export function AvatarScene({config}:{config:AvatarConfig}){
 const c=parseAvatar(config);
 return <div className="avatar-studio-scene" style={{background:backgrounds[c.background],borderColor:frames[c.frame]}} role="img" aria-label={`ตัวอย่างตัวละคร ${labels[c.animal]}`}>
 <div className="avatar-studio-character"><SakuraAnimalAvatar animal={c.animal}/><svg className="avatar-studio-layer" viewBox="0 0 160 180" aria-hidden="true">
 <path d="M53 121Q40 135 47 154Q80 167 113 154Q120 135 107 121L91 129 80 143 69 129Z" fill={clothes[c.outfit]} stroke="#79677c" strokeWidth="2"/><path d="M76 140h8v8h-8z" fill="#f4d99a"/>
 {c.outfit==='uniform'&&<g stroke="#596c86" strokeWidth="2"><path d="M61 124l19 10 19-10M52 151h56" fill="none"/><path d="M80 134l-5 9 5 7 5-7z" fill="#7890b1"/></g>}
 {c.outfit==='hoodie'&&<g stroke="#598979" strokeWidth="2" fill="none"><path d="M56 123q24 24 48 0M74 135v10m12-10v10"/><path d="M65 148q15 4 30 0l-4 9H69z" fill="#a1d0bf"/></g>}
 {c.outfit==='royal'&&<g stroke="#a7774b" strokeWidth="2"><path d="M53 124l54 30M107 124L53 154" stroke="#f4d99a" strokeWidth="4"/><circle cx="80" cy="140" r="5" fill="#f6db95"/></g>}
 {c.hat==='wizard'&&<g transform="translate(32 1)"><path d="M20 42L45 2Q49 -1 55 10L72 42Z" fill="#67518d" stroke="#49376a" strokeWidth="2"/><ellipse cx="46" cy="43" rx="42" ry="8" fill="#67518d"/><path d="m46 15 3 7 8 1-6 5 2 8-7-5-7 5 2-8-6-5 8-1z" fill="#f5d78c"/></g>}
 {c.hat==='crown'&&<path d="M50 44L45 17 67 30 80 12 93 30 115 17 110 44Z" fill="#f7d887" stroke="#b59458" strokeWidth="2"/>}
 {c.hat==='beret'&&<g fill="#c995b1" stroke="#966a83" strokeWidth="2"><ellipse cx="80" cy="31" rx="34" ry="16"/><path d="M79 17l5-8"/></g>}
 {c.hat==='flower'&&<g transform="translate(116 34)" fill="#e9a6c5" stroke="#b97f9c">{[0,72,144,216,288].map(a=><ellipse key={a} cy="-8" rx="5" ry="9" transform={'rotate('+a+')'}/>)}<circle r="4" fill="#f7d989"/></g>}
 {c.accessory==='wand'&&<g stroke="#a9825b" strokeWidth="4"><path d="M118 144l18-43"/><path d="m136 89 3 8 9 1-7 6 2 9-7-5-7 5 2-9-7-6 9-1z" strokeWidth="1" fill="#f5d78c"/></g>}
 {c.accessory==='book'&&<g stroke="#877297" strokeWidth="2"><path d="M100 132q10-6 22 0v20q-12-5-22 0q-10-5-22 0v-20q12-6 22 0z" fill="#fff8ed"/><path d="M100 132v20"/></g>}
 {c.accessory==='star'&&<path d="m120 120 4 10 11 1-8 7 2 11-9-6-9 6 2-11-8-7 11-1z" fill="#f5d78c" stroke="#b9985c"/>}
 </svg></div>
 {c.pet!=='none'&&<svg className="avatar-studio-pet" viewBox="0 0 64 48" aria-hidden="true"><g stroke="#9a849b" strokeWidth="1.5">{c.pet==='cloud'?<path d="M9 36Q0 26 13 20Q14 5 30 12Q43 1 49 18Q66 20 57 36Z" fill="#fff8fb"/>:c.pet==='star'?<path d="M32 4 40 17 56 19 44 30 48 45 32 38 16 45 20 30 8 19 24 17Z" fill="#f8d88c"/>:<path d="M9 36Q9 24 20 18Q32-1 44 18Q55 24 55 36Q32 47 9 36Z" fill="#b7e0cf"/>}<g fill="#655669" stroke="none"><circle cx="25" cy="29" r="2"/><circle cx="39" cy="29" r="2"/><path d="M29 34q3 3 6 0" fill="none" stroke="#655669"/></g></g></svg>}
 <span className="avatar-studio-sparkle" aria-hidden="true">✦</span></div>
}
export default function AvatarStudio({teacher=false}:{teacher?:boolean}){
 const [config,setConfig]=useState<AvatarConfig>({...DEFAULT_AVATAR});
 return <details className="avatar-studio"><summary>{teacher?'Teacher Profile Studio':'Avatar Studio'} · แต่งตัวละคร</summary><p>{teacher?'ครูทดลองแต่งฟรี':'ชุดทดลองฟรีสำหรับนักเรียน'} · ตัวอย่างในหน้านี้เท่านั้น ยังไม่มีคลังไอเทม แต้ม หรือการบันทึกโปรไฟล์</p><AvatarScene config={config}/><div className="avatar-studio-fields">{(Object.keys(fields) as (keyof AvatarConfig)[]).map(k=><label key={k}>{fields[k]}<select value={config[k]} onChange={e=>setConfig(old=>parseAvatar({...old,[k]:e.target.value}))}>{AVATAR_CHOICES[k].map(v=><option key={v} value={v}>{labels[v]??v}</option>)}</select></label>)}</div><div className="filters"><button type="button" onClick={()=>setConfig({...DEFAULT_AVATAR})}>คืนค่าเริ่มต้น</button><button type="button" onClick={()=>setConfig({animal:'cat',hat:'wizard',outfit:'wizard',accessory:'wand',background:'magic',frame:'moon',pet:'star'})}>ชุด Magic Academy</button></div></details>
}
