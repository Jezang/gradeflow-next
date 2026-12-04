'use client';
import {useState} from 'react';
import {AvatarScene} from '../../components/avatar-studio';
import ShareStudio from '../../components/share-studio';
import {AVATAR_CHOICES,parseAvatar,type AvatarConfig} from '../../../lib/avatar-studio';
import {profilePreview,type MeritState} from '../../../lib/merit-approval-rehearsal';
const animals:Record<AvatarConfig['animal'],string>={cat:'แมว',rabbit:'กระต่าย',bear:'หมี',panda:'แพนด้า'};
export default function StudentProfileDemo({state,student,onAnimal}:{state:MeritState;student:string;onAnimal:(animal:AvatarConfig['animal'])=>void}){
 const p=profilePreview(state,student),[motion,setMotion]=useState(false);
 const [favorites,setFavorites]=useState<Record<string,AvatarConfig[]>>({});
 const saved=favorites[student]??[];
 const [preview,setPreview]=useState<{student:string;config:AvatarConfig}|null>(null);
 const active=preview?.student===student?preview.config:p.config;
 const isSaved=saved.some(c=>JSON.stringify(c)===JSON.stringify(p.config));
 function saveFavorite(){if(isSaved||saved.length>=3)return;setFavorites(old=>({...old,[student]:[...(old[student]??[]),parseAvatar(p.config)].slice(0,3)}))}
 function removeFavorite(index:number){setFavorites(old=>({...old,[student]:(old[student]??[]).filter((_,i)=>i!==index)}));setPreview(null)}
 return <section className="exam-manager-section profile-rehearsal"><small>SAKURA · STUDENT STUDIO</small><h2>My Sakura Profile</h2><p>ตัวละครและชุดที่เลือกจากตู้เสื้อผ้า · ตัวอย่างเท่านั้น</p>
 <div className={motion?'profile-rehearsal-motion':''}><AvatarScene config={active}/></div>
 <label>ตัวละครฟรี<select aria-label="ตัวละครฟรี" value={p.config.animal} onChange={e=>{setPreview(null);onAnimal(e.target.value as AvatarConfig['animal'])}}>{AVATAR_CHOICES.animal.map(a=><option key={a} value={a}>{animals[a]}</option>)}</select></label>
 <button type="button" aria-pressed={motion} onClick={()=>setMotion(v=>!v)}>{motion?'ปิดแอนิเมชัน':'เปิดแอนิเมชัน'}</button>
 <p>ไอเทมในตู้ {p.ownedCount} รายการ</p><p>{p.hasRoyalCostume?'มีชุด Champion Royal ในตู้เสื้อผ้า (ไม่ใช่รางวัลผลการเรียน)':'ยังไม่มีชุด Champion Royal'}</p>
 <section className="sakura-favorites" aria-label="ชุดโปรด"><h3>ชุดโปรดของฉัน</h3><p>เก็บชุดที่สวมอยู่ได้ 3 แบบต่อโปรไฟล์จำลอง · หายเมื่อรีโหลด · ไม่เสียแต้ม</p><button type="button" disabled={isSaved||saved.length>=3} onClick={saveFavorite}>บันทึกชุดที่สวมอยู่</button><div className="sakura-favorite-grid">{saved.map((config,i)=><article key={i}><AvatarScene config={config}/><strong>ชุดโปรด {i+1}</strong><button type="button" onClick={()=>setPreview({student,config})}>ดูตัวอย่างชุดโปรด {i+1}</button><button type="button" onClick={()=>removeFavorite(i)}>ลบชุดโปรด {i+1}</button></article>)}</div>{preview?.student===student&&<p role="status">กำลังดูตัวอย่างเท่านั้น ไม่เปลี่ยนชุดที่สวมอยู่ <button type="button" onClick={()=>setPreview(null)}>กลับชุดปัจจุบัน</button></p>}</section>
 <ShareStudio key={student+JSON.stringify(p.config)} kind="avatar"><AvatarScene config={p.config}/></ShareStudio>
 <p>ภาพแชร์มีเฉพาะตัวละคร ไม่แสดงชื่อ ห้อง คะแนน อันดับหรือแต้มจริง</p></section>
}
