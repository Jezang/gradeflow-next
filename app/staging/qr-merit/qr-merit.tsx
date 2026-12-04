'use client';
import {useEffect,useState} from 'react';
import QRCode from 'qrcode';
import {DEMO_ROOM,DEMO_IDS,demoQr,checkIn,previewWallet,previewExchange,type DemoCheckin} from '../../../lib/qr-merit-rehearsal';
const session={room:DEMO_ROOM,date:'2026-12-01',period:'2',nonce:'demo-nonce-01',opensAt:1000,lateAt:2000,closesAt:3000};
const token=demoQr(session);
export default function QrMeritDemo(){
 const [student,setStudent]=useState<string>(DEMO_IDS[0]),[marks,setMarks]=useState<DemoCheckin[]>([]),[qr,setQr]=useState(''),[time,setTime]=useState('1000'),[input,setInput]=useState(token),[message,setMessage]=useState(''),[requested,setRequested]=useState('1');
 useEffect(()=>{let active=true;QRCode.toDataURL(token,{width:200,margin:2}).then(url=>{if(active)setQr(url)}).catch(()=>{if(active)setQr('')});return()=>{active=false}},[]);
 const wallet=previewWallet(student,marks,5,2);
 const valid=/^[1-9]$/.test(requested);
 const exchange=valid?previewExchange(wallet.balance,Number(requested),5,2,2):null;
 function scan(){try{setMarks(checkIn(session,input,student,Number(time),marks));setMessage('บันทึกการสแกนจำลองสำเร็จ')}catch{setMessage('ปฏิเสธการสแกน: ข้อมูลไม่ตรง หมดเวลา หรือเช็กชื่อซ้ำ')}}
 return <main className="panel exam-manager-mobile exam-monitor">
 <header className="exam-manager-heading"><small>SAKURA · ATTENDANCE STUDIO</small><h1>QR Smart Attendance</h1><p>ห้อง DEMO · คาบ 2 · ข้อมูลสมมติเท่านั้น</p></header>
 <section className="exam-manager-section"><h2>ทดลองเช็กชื่อ</h2>{qr&&<img src={qr} width={200} height={200} alt="QR เช็กชื่อจำลอง"/>}<p>QR นี้มีข้อมูลทดลองเท่านั้น ไม่ใช่รหัสสำหรับเช็กชื่อจริง</p>
 <div className="exam-manager-fields"><label>นักเรียน<select aria-label="นักเรียน" value={student} onChange={e=>{setStudent(e.target.value);setMessage('')}}>{DEMO_IDS.map((id,i)=><option key={id} value={id}>นักเรียนจำลอง {i+1}</option>)}</select></label><label>เวลาเข้าเรียน<select aria-label="เวลาเข้าเรียน" value={time} onChange={e=>setTime(e.target.value)}><option value="1000">มาเรียนตรงเวลา</option><option value="2000">มาสาย</option><option value="3000">หมดเวลา</option></select></label><label>ข้อมูล QR จำลอง<input aria-label="ข้อมูล QR จำลอง" value={input} onChange={e=>setInput(e.target.value)}/></label></div>
 <div className="filters"><button type="button" onClick={scan}>จำลองการสแกน</button><button type="button" onClick={()=>{setMarks([]);setInput(token);setMessage('')}}>เริ่มใหม่</button></div><p role="status">{message}</p></section>
 <section className="exam-manager-section"><h2>Sakura Merit Wallet</h2><p><strong>{wallet.balance} Petals</strong> · แต้มจำลองของนักเรียนที่เลือก</p><ul>{wallet.ledger.map(e=><li key={e.id}>{e.status==='present'?'มาเรียน':'มาสาย'} · +{e.points} แต้ม</li>)}</ul><p>มา 5 แต้ม · สาย 2 แต้ม</p></section>
 <section className="exam-manager-section"><h2>ทดลองขอแลกแต้ม</h2><p>เกณฑ์ตัวอย่าง 5 แต้มต่อ 1 คะแนน · สูงสุด 2 คะแนน · ไม่ใช่เกณฑ์จริง</p><label>คะแนนที่ต้องการ<input type="number" min="1" max="9" value={requested} onChange={e=>setRequested(e.target.value)}/></label><p role="status">{exchange?.status==='pending-teacher-review'?'ตัวอย่างคำขอ: รอครูตรวจสอบ · ใช้ '+exchange.cost+' แต้ม (ยังไม่หัก)':exchange?'แต้มไม่พอหรือเกินเพดาน':'กรุณาระบุคะแนนเป็นจำนวนเต็ม 1–9'}</p></section>
 <footer>ไม่เปิดกล้อง ไม่เชื่อม Firebase ไม่บันทึกคะแนนหรือหักแต้มจริง การอนุมัติจริงยังไม่เปิด</footer></main>
}
