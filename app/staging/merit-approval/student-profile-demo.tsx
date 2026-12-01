'use client';
import {useState} from 'react';
import {AvatarScene} from '../../components/avatar-studio';
import ShareStudio from '../../components/share-studio';
import {AVATAR_CHOICES,type AvatarConfig} from '../../../lib/avatar-studio';
import {profilePreview,type MeritState} from '../../../lib/merit-approval-rehearsal';
const animals:Record<AvatarConfig['animal'],string>={cat:'แมว',rabbit:'กระต่าย',bear:'หมี',panda:'แพนด้า'};
export default function StudentProfileDemo({state,student,onAnimal}:{state:MeritState;student:string;onAnimal:(animal:AvatarConfig['animal'])=>void}){
 const p=profilePreview(state,student),[motion,setMotion]=useState(false);
 return <section className="exam-manager-section profile-rehearsal"><small>SAKURA · STUDENT STUDIO</small><h2>My Sakura Profile</h2><p>ตัวละครและชุดที่เลือกจากตู้เสื้อผ้า · ตัวอย่างเท่านั้น</p>
 <div className={motion?'profile-rehearsal-motion':''}><AvatarScene config={p.config}/></div>
 <label>ตัวละครฟรี<select aria-label="ตัวละครฟรี" value={p.config.animal} onChange={e=>onAnimal(e.target.value as AvatarConfig['animal'])}>{AVATAR_CHOICES.animal.map(a=><option key={a} value={a}>{animals[a]}</option>)}</select></label>
 <button type="button" aria-pressed={motion} onClick={()=>setMotion(v=>!v)}>{motion?'ปิดแอนิเมชัน':'เปิดแอนิเมชัน'}</button>
 <p>ไอเทมในตู้ {p.ownedCount} รายการ</p><p>{p.hasRoyalCostume?'มีชุด Champion Royal ในตู้เสื้อผ้า (ไม่ใช่รางวัลผลการเรียน)':'ยังไม่มีชุด Champion Royal'}</p>
 <ShareStudio key={student+JSON.stringify(p.config)} kind="avatar"><AvatarScene config={p.config}/></ShareStudio>
 <p>ภาพแชร์มีเฉพาะตัวละคร ไม่แสดงชื่อ ห้อง คะแนน อันดับหรือแต้มจริง</p></section>
}
