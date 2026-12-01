'use client';
import {useEffect,useState} from 'react';
import {onAuthStateChanged} from 'firebase/auth';
import {firebaseServices} from '../../../lib/firebase';
import {firebaseMode} from '../../../lib/firebase-target';
import AcademicDemo from '../../staging/academic-demo/academic-demo';

export default function LocalAcademicRehearsal(){
 const [state,setState]=useState<'loading'|'ready'|'blocked'>('loading');
 useEffect(()=>{
  if(firebaseMode!=='emulator'){setState('blocked');return}
  try{
   const {auth}=firebaseServices();
   return onAuthStateChanged(auth,user=>setState(user?.uid==='academic-browser-teacher'?'ready':'blocked'),()=>setState('blocked'));
  }catch{setState('blocked')}
 },[]);
 if(state==='loading')return <main><p role="status">กำลังโหลดบัญชีครูจำลอง…</p></main>;
 if(state==='blocked')return <main><p role="alert">ต้องเข้าสู่ระบบด้วยบัญชีครูจำลองของชุดทดสอบ Emulator เท่านั้น</p></main>;
 return <AcademicDemo emulatorPersistence/>;
}
