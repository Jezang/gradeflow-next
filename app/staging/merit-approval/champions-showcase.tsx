'use client';
import {useState} from 'react';
import {demoChampionsShowcase} from '../../../lib/champions-showcase-rehearsal';
import {profilePreview,type MeritState} from '../../../lib/merit-approval-rehearsal';
import {AvatarScene} from '../../components/avatar-studio';
import ShareStudio from '../../components/share-studio';
const colors={flower:'#d78cab',medal:'#c9a258',star:'#9d8dcb',heart:'#7cab98'};
function BadgeArt({kind,earned}:{kind:keyof typeof colors;earned:boolean}){
 const fill=earned?colors[kind]:'#c6bec9';
 return <svg width="60" height="60" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" fill={earned?'#fff5fa':'#f1edf2'} stroke={fill} strokeWidth="2"/>{kind==='flower'?<g fill={fill}>{[0,72,144,216,288].map(a=><ellipse key={a} cx="32" cy="22" rx="7" ry="12" transform={'rotate('+a+' 32 32)'}/>)}<circle cx="32" cy="32" r="6" fill="#f9e2a5"/></g>:kind==='heart'?<path d="M32 49C24 40 10 32 15 22Q22 11 32 23Q42 11 49 22C54 32 40 40 32 49Z" fill={fill}/>:kind==='star'?<path d="m32 13 6 12 14 2-10 10 2 14-12-7-12 7 2-14-10-10 14-2z" fill={fill}/>:<g fill={fill}><path d="M18 11h12l6 21-12 5zM46 11H34l-6 21 12 5z"/><circle cx="32" cy="39" r="15" stroke="#fff7e7" strokeWidth="2"/></g>}</svg>
}
export default function ChampionsShowcase({state,student}:{state:MeritState;student:string}){
 const [filter,setFilter]=useState<'all'|'earned'>('all');
 const [celebration,setCelebration]=useState(0);
 const p=profilePreview(state,student),s=demoChampionsShowcase(student);
 return <section className="exam-manager-section champions-rehearsal"><small>SAKURA · ACHIEVEMENT STUDIO</small><h2>Sakura Champions 2.5</h2><p>รางวัลจากความพยายาม · ข้อมูลสมมติเท่านั้น · ไม่มีอันดับสาธารณะ</p><div key={student+':'+celebration} className={celebration?'champions-celebration':''}><AvatarScene config={p.config}/></div><button type="button" onClick={()=>setCelebration(n=>n+1)}>ฉลองความพยายาม</button><p>แอนิเมชันตัวอย่าง · ไม่เปลี่ยนเหรียญหรือคะแนนจริง</p><p>สะสมเหรียญ {s.earnedCount} / {s.badges.length} · ไม่ต้องใช้ Petals</p>
 <label>แสดงเหรียญ<select aria-label="แสดงเหรียญ" value={filter} onChange={e=>setFilter(e.target.value==='earned'?'earned':'all')}><option value="all">ทั้งหมด</option><option value="earned">ได้รับแล้ว</option></select></label>
 <div className="champions-rehearsal-grid">{s.badges.filter(b=>filter==='all'||b.earned).map(b=><article key={b.id} className="champions-rehearsal-badge"><BadgeArt kind={b.kind} earned={b.earned}/><strong>{b.title}</strong><small>{b.description}</small><span>{b.earned?'ได้รับในแบบจำลอง':'ยังไม่ผ่านเกณฑ์'}</span></article>)}</div>
 <p>ชุด Champion Royal เป็นของตกแต่ง ไม่ใช่เหรียญความสำเร็จ</p><ShareStudio kind="champions" key={student}/><p>การ์ดแชร์เป็นภาพฉลองทั่วไป ไม่เปิดเผยชื่อ คะแนน อันดับ หรือผลการเรียน</p></section>
}
