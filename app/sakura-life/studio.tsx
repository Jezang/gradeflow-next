'use client';
import {useState} from 'react';
import {AvatarScene} from '../components/avatar-studio';
import ShareStudio from '../components/share-studio';
import {AVATAR_CHOICES,DEFAULT_AVATAR,parseAvatar,type AvatarConfig} from '../../lib/avatar-studio';
const fields={animal:'ตัวละคร',hat:'หมวก',outfit:'ชุด',accessory:'เครื่องประดับ',background:'ฉากหลัง',frame:'กรอบ',pet:'สัตว์เลี้ยง'} as const;
const labels:Record<string,string>={cat:'แมว',rabbit:'กระต่าย',bear:'หมี',panda:'แพนด้า',none:'ไม่ใส่',flower:'ซากุระ',wizard:'นักเวท',uniform:'ชุดนักเรียน',hoodie:'เสื้อฮู้ด',royal:'ชุดราชวงศ์',crown:'มงกุฎ',beret:'หมวกเบเรต์',mint:'มิ้นต์',rose:'ชมพู',lavender:'ลาเวนเดอร์',star:'ดาว',book:'หนังสือ',wand:'ไม้กายสิทธิ์',sakura:'สวนซากุระ',forest:'ป่ามัทฉะ',magic:'Magic Academy',gold:'ทอง',moon:'พระจันทร์',cloud:'เมฆ',slime:'สไลม์'};
export default function CosmeticsStudio(){
 const [config,setConfig]=useState<AvatarConfig>({...DEFAULT_AVATAR});
 return <main className="limited-sakura"><header><small>GRADEFLOW NEXT · SAKURA LIFE</small><h1>Avatar & Share Studio</h1><p>ห้องทดลองแต่งตัวฟรี · ข้อมูลสมมติเท่านั้น ไม่เชื่อมบัญชี คะแนน หรือฐานข้อมูล การตั้งค่าจะหายเมื่อรีโหลด</p></header><section className="limited-sakura-card"><AvatarScene config={config}/><div className="avatar-studio-fields">{(Object.keys(fields) as (keyof AvatarConfig)[]).map(k=><label key={k}>{fields[k]}<select value={config[k]} onChange={e=>setConfig(old=>parseAvatar({...old,[k]:e.target.value}))}>{AVATAR_CHOICES[k].map(v=><option key={v} value={v}>{labels[v]??v}</option>)}</select></label>)}</div><div className="limited-sakura-actions"><button type="button" onClick={()=>setConfig({...DEFAULT_AVATAR})}>คืนค่าเริ่มต้น</button><button type="button" onClick={()=>setConfig({animal:'cat',hat:'wizard',outfit:'wizard',accessory:'wand',background:'magic',frame:'moon',pet:'star'})}>Magic Academy</button></div></section><section className="limited-sakura-card"><ShareStudio key={JSON.stringify(config)} kind="avatar"><AvatarScene config={config}/></ShareStudio><ShareStudio kind="champions"/></section><a href="/">กลับ GradeFlow Next</a></main>;
}
