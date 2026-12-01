'use client';
import {useEffect,useState} from 'react';
import QRCode from 'qrcode';
import {DEMO_QR_SESSION,demoQr} from '../../../lib/qr-merit-rehearsal';
import {attendanceCredit,recordMeritCheckin,walletSummary,type MeritState} from '../../../lib/merit-approval-rehearsal';
const token=demoQr(DEMO_QR_SESSION);
export default function UnifiedAttendance({state,student,onChange}:{state:MeritState;student:string;onChange:(action:(s:MeritState)=>MeritState,message:string)=>void}){
 const [qr,setQr]=useState(''),[input,setInput]=useState(token),[time,setTime]=useState('1000');
 useEffect(()=>{let active=true;QRCode.toDataURL(token,{width:180,margin:2}).then(url=>{if(active)setQr(url)}).catch(()=>{if(active)setQr('')});return()=>{active=false}},[]);
 const credit=attendanceCredit(state,student),wallet=walletSummary(state,student);
 return <section className="exam-manager-section"><small>SAKURA · UNIFIED WALLET</small><h2>เช็กชื่อเข้ากระเป๋ากลาง</h2><p>นักเรียนที่เลือกด้านล่าง · คาบ 2 · ข้อมูลสมมติเท่านั้น</p>{qr&&<img src={qr} width={180} height={180} alt="QR กระเป๋ากลางจำลอง"/>}
 <div className="exam-manager-fields"><label>เวลาสแกนกระเป๋ากลาง<select aria-label="เวลาสแกนกระเป๋ากลาง" value={time} onChange={e=>setTime(e.target.value)}><option value="1000">ตรงเวลา +5</option><option value="2000">มาสาย +2</option><option value="3000">หมดเวลา</option></select></label><label>รหัส QR กระเป๋ากลาง<input value={input} onChange={e=>setInput(e.target.value)}/></label></div>
 <button type="button" onClick={()=>onChange(s=>recordMeritCheckin(s,input,student,Number(time)),'รับแต้มเข้ากระเป๋ากลางจำลองแล้ว')}>สแกนเข้ากระเป๋ากลาง</button>
 <p>แต้มจากการเช็กชื่อ {credit.balance} Petals</p><p>ยอดกระเป๋ากลาง {wallet.balance} Petals</p><ul>{credit.ledger.map(e=><li key={e.id}>{e.status==='present'?'ตรงเวลา':'มาสาย'} · +{e.points} Petals</li>)}</ul><p>หนึ่งครั้งต่อคาบและนักเรียน · ไม่เปิดกล้องจริง</p></section>
}
