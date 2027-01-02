'use client';
import {useState,useEffect,type FormEvent} from 'react';
import {onAuthStateChanged,createUserWithEmailAndPassword,sendEmailVerification,signOut,type User} from 'firebase/auth';
import {doc,getDoc,serverTimestamp,setDoc} from 'firebase/firestore';
import {firebaseServices} from '../../lib/firebase';
import {parseTeacherAllowlist,isAllowedTeacherEmail} from '../../lib/access';
import Link from 'next/link';
import {SakuraAnimalAvatar} from '../workspace/sakura-animals';
import '../login/sakura.css';

const teacherAllowlist=parseTeacherAllowlist({
 NEXT_PUBLIC_TEACHER_ALLOWED_DOMAINS:process.env.NEXT_PUBLIC_TEACHER_ALLOWED_DOMAINS,
 NEXT_PUBLIC_TEACHER_ALLOWED_EMAILS:process.env.NEXT_PUBLIC_TEACHER_ALLOWED_EMAILS,
});

export default function Register(){
 const [user,setUser]=useState<User|null>(null),[ready,setReady]=useState(false),[name,setName]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[status,setStatus]=useState('');
 useEffect(()=>onAuthStateChanged(firebaseServices().auth,u=>{setUser(u);setReady(true)}),[]);
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);try{
 const candidateEmail=user?.email??email.trim();
 const allowCheck=isAllowedTeacherEmail(candidateEmail,teacherAllowlist);
 if(!allowCheck.allowed){
  setStatus(allowCheck.reason==='invalid-email'
   ?'รูปแบบอีเมลไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง'
   :allowCheck.reason==='allowlist-config-invalid'
   ?'การตั้งค่ารายการอีเมลที่อนุญาตไม่ถูกต้อง ระบบจึงระงับการลงทะเบียนชั่วคราว กรุณาติดต่อเจ้าของระบบ'
   :'อีเมลนี้ไม่อยู่ในรายการโดเมนหรือบัญชีครูที่ได้รับอนุญาต กรุณาติดต่อเจ้าของระบบ');
  return;
 }
 const {auth,db}=firebaseServices();let u=auth.currentUser;if(!u){u=(await createUserWithEmailAndPassword(auth,allowCheck.normalizedEmail!,password)).user;setPassword('');}
 if(!u.emailVerified){await sendEmailVerification(u);setStatus('ส่งอีเมลยืนยันแล้ว กรุณายืนยันอีเมล จากนั้นกดส่งคำขออีกครั้ง');return;}
 await u.getIdToken(true);
 const ref=doc(db,'teacherRequests',u.uid);const profile=await getDoc(doc(db,'profiles',u.uid));if(profile.exists()){setStatus('บัญชีนี้มีโปรไฟล์แล้ว กรุณาเข้าสู่ระบบ');return;}
 const old=await getDoc(ref);if(old.exists()){setStatus('มีคำขอแล้ว: '+old.data().status);return;}
 await setDoc(ref,{name:name.trim(),email:u.email,status:'pending',createdAt:serverTimestamp()});setStatus('ส่งคำขอแล้ว กรุณารอเจ้าของระบบอนุมัติ');
 }catch{setStatus('ดำเนินการไม่สำเร็จ กรุณาตรวจสอบบัญชีหรือกลับไปเข้าสู่ระบบแล้วลองใหม่')}finally{setBusy(false)}}
 async function refresh(){try{await firebaseServices().auth.currentUser?.reload();setUser(firebaseServices().auth.currentUser);setStatus('ตรวจสอบอีเมลแล้ว กรุณากดส่งคำขอ')}catch{setStatus('ตรวจสอบไม่สำเร็จ')}}
 return <main className="sakura-login auth-register"><section className="sakura-art"><div aria-hidden="true" style={{width:88,height:99}}><SakuraAnimalAvatar animal="rabbit"/></div><h2>เติบโตไปด้วยกัน</h2><p>เริ่มต้นพื้นที่ทำงานของคุณครูด้วย 3 ขั้นตอน</p><ol className="auth-steps"><li><span>1</span>สมัครบัญชี</li><li><span>2</span>ยืนยันอีเมล</li><li><span>3</span>รออนุมัติ</li></ol></section><section className="sakura-form"><small>SAKURA CLASSROOM · TEACHER</small><h1>ลงทะเบียนคุณครู</h1><p>สมัครบัญชี ยืนยันอีเมล และรอเจ้าของระบบอนุมัติ ก่อนเข้าถึงพื้นที่ทำงาน</p>{teacherAllowlist.enforced&&teacherAllowlist.configInvalid&&<small role="alert">การตั้งค่ารายการอีเมลที่อนุญาตไม่สมบูรณ์ ระบบระงับการลงทะเบียนชั่วคราว (fail-closed) กรุณาติดต่อเจ้าของระบบ</small>}{teacherAllowlist.enforced&&!teacherAllowlist.configInvalid&&teacherAllowlist.domains.length>0&&<small>ตัวกรองหน้าลงทะเบียน (UX guardrail): โดเมน {teacherAllowlist.domains.join(', ')} · การอนุญาตสิทธิ์จริงยังคงต้องรอเจ้าของระบบอนุมัติผ่าน Firestore Rules</small>}<form onSubmit={submit} style={{display:'grid',gap:12}}><label>ชื่อ-นามสกุล<input required maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>{user?<p>{user.email}</p>:<><label>อีเมล<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email"/></label><label>รหัสผ่าน<input type="password" required minLength={8} value={password} onChange={e=>setPassword(e.target.value)} autoComplete="new-password"/></label></>}<button className="primary" disabled={!ready||busy}>ส่งคำขอลงทะเบียน</button></form>{user&&<><button disabled={busy} onClick={refresh}>ยืนยันอีเมลแล้ว / ตรวจสอบอีกครั้ง</button><button onClick={()=>signOut(firebaseServices().auth).catch(()=>setStatus('ออกจากระบบไม่สำเร็จ'))}>ออกจากระบบ</button></>}<p className="login-status" role="status">{status||"บัญชีต้องได้รับอนุมัติก่อนใช้งาน"}</p><Link className="auth-action" href="/login">กลับหน้าเข้าสู่ระบบ</Link></section></main>
}
