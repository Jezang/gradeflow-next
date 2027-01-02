'use client';
import {useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
import {detectInstallGuidance,isSensitivePwaPath} from '../../lib/pwa-policy';

type BeforeInstallPromptEvent=Event&{
 prompt:()=>Promise<void>;
 userChoice:Promise<{outcome:'accepted'|'dismissed'}>;
};

const DISMISS_KEY='gradeflow-pwa-install-dismissed';

export function PwaStatusBanner(){
 const pathname=usePathname()||'/';
 const [online,setOnline]=useState(true);
 const [reconnected,setReconnected]=useState(false);
 const [deferredPrompt,setDeferredPrompt]=useState<BeforeInstallPromptEvent|null>(null);
 const [standalone,setStandalone]=useState(true);
 const [userAgent,setUserAgent]=useState('');
 const [dismissed,setDismissed]=useState(true);
 const [installNotice,setInstallNotice]=useState('');

 useEffect(()=>{
  setOnline(navigator.onLine);
  setUserAgent(navigator.userAgent||'');
  const isStandalone=window.matchMedia('(display-mode: standalone)').matches
   ||(navigator as Navigator&{standalone?:boolean}).standalone===true;
  setStandalone(isStandalone);
  try{
   setDismissed(localStorage.getItem(DISMISS_KEY)==='1');
  }catch{
   setDismissed(false);
  }

  function handleOffline(){
   setOnline(false);
   setReconnected(false);
  }
  function handleOnline(){
   setOnline(true);
   setReconnected(true);
  }
  function handleInstallPrompt(ev:Event){
   ev.preventDefault();
   setDeferredPrompt(ev as BeforeInstallPromptEvent);
  }
  function handleInstalled(){
   setStandalone(true);
   setDeferredPrompt(null);
  }

  window.addEventListener('offline',handleOffline);
  window.addEventListener('online',handleOnline);
  window.addEventListener('beforeinstallprompt',handleInstallPrompt);
  window.addEventListener('appinstalled',handleInstalled);
  return()=>{
   window.removeEventListener('offline',handleOffline);
   window.removeEventListener('online',handleOnline);
   window.removeEventListener('beforeinstallprompt',handleInstallPrompt);
   window.removeEventListener('appinstalled',handleInstalled);
  };
 },[]);

 function dismissInstall(){
  setDismissed(true);
  try{localStorage.setItem(DISMISS_KEY,'1');}catch{}
 }

 async function triggerInstall(){
  if(!deferredPrompt)return;
  setInstallNotice('');
  try{
   await deferredPrompt.prompt();
   const choice=await deferredPrompt.userChoice;
   if(choice.outcome==='accepted'){
    setStandalone(true);
   }else{
    setInstallNotice('ยกเลิกการติดตั้งแล้ว สามารถติดตั้งภายหลังผ่านเมนูของเบราว์เซอร์ได้');
   }
  }catch{
   setInstallNotice('ไม่สามารถเปิดหน้าต่างติดตั้งแอปได้ในขณะนี้ สามารถติดตั้งผ่านเมนูของเบราว์เซอร์ได้');
  }finally{
   setDeferredPrompt(null);
  }
 }

 const guidance=detectInstallGuidance({
  userAgent,
  isStandalone:standalone,
  hasDeferredPrompt:deferredPrompt!==null,
 });

 const showInstallBanner=!dismissed
  &&!isSensitivePwaPath(pathname)
  &&(pathname.startsWith('/workspace')||pathname.startsWith('/login'))
  &&(guidance==='native-prompt'||guidance==='ios-safari-guide');

 if(online&&!reconnected&&!showInstallBanner&&!installNotice)return null;

 return (
  <div
   style={{
    display:'grid',
    gap:'6px',
    padding:'8px 14px',
    fontSize:'13px',
    background:online?'#f9eef3':'#fff3cd',
    color:online?'#34483f':'#664d03',
    borderBottom:'1px solid #eedfe4',
   }}
  >
   {!online&&(
    <div role="alert" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'8px',flexWrap:'wrap'}}>
     <span>
      <strong>ออฟไลน์อยู่:</strong> ระบบไม่เก็บคะแนนลงเครื่องอัตโนมัติ — กรุณารอเชื่อมต่ออินเทอร์เน็ตก่อนบันทึกหรือกดตรวจสถานะล่าสุดเมื่อกลับมาออนไลน์
     </span>
    </div>
   )}
   {online&&reconnected&&(
    <div role="status" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'8px',flexWrap:'wrap'}}>
     <span>กลับมาออนไลน์แล้ว — หากมีรอบนำเข้าคะแนนค้างอยู่ กรุณากดตรวจสถานะล่าสุดจากเซิร์ฟเวอร์ก่อนดำเนินการต่อ</span>
     <button type="button" style={{padding:'4px 10px',fontSize:'12px'}} onClick={()=>setReconnected(false)}>รับทราบ</button>
    </div>
   )}
   {installNotice&&(
    <div role="status" style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'8px',flexWrap:'wrap'}}>
     <span>{installNotice}</span>
     <button type="button" style={{padding:'4px 10px',fontSize:'12px'}} onClick={()=>setInstallNotice('')}>ปิด</button>
    </div>
   )}
   {showInstallBanner&&(
    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:'8px',flexWrap:'wrap'}}>
     {guidance==='native-prompt'?(
      <>
       <span>ติดตั้ง <strong>GradeFlow</strong> ไว้บนหน้าจอหลักเพื่อเปิดใช้งานได้เร็วขึ้น</span>
       <div style={{display:'flex',gap:'6px'}}>
        <button type="button" className="primary" style={{padding:'4px 12px',fontSize:'12px'}} onClick={()=>void triggerInstall()}>ติดตั้งแอป</button>
        <button type="button" style={{padding:'4px 10px',fontSize:'12px'}} onClick={dismissInstall}>ไว้ทีหลัง</button>
       </div>
      </>
     ):(
      <>
       <span>ติดตั้ง <strong>GradeFlow</strong> บน iPhone: แตะปุ่ม <strong>แชร์</strong> ใน Safari แล้วเลือก <strong>เพิ่มไปยังหน้าจอโฮม</strong></span>
       <button type="button" style={{padding:'4px 10px',fontSize:'12px'}} onClick={dismissInstall}>ปิดคำแนะนำ</button>
      </>
     )}
    </div>
   )}
  </div>
 );
}
