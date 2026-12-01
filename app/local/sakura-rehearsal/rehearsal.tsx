'use client';
import {useEffect,useState} from 'react';
import QrMeritDemo from '../../staging/qr-merit/qr-merit';
import MeritApproval from '../../staging/merit-approval/merit-approval';
export default function SakuraRehearsal(){
 const [view,setView]=useState<'qr'|'studio'>('studio'),[ready,setReady]=useState(false);
 useEffect(()=>setReady(true),[]);
 return <div data-sakura-ready={ready?'true':'false'}>
 <nav aria-label="ระบบทดลอง Sakura"><button type="button" onClick={()=>setView('studio')}>ทดลอง Sakura Studio</button><button type="button" onClick={()=>setView('qr')}>ทดลอง QR Attendance</button></nav>
 {view==='qr'?<QrMeritDemo/>:<MeritApproval/>}
 </div>
}
