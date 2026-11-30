'use client';
import {useState} from 'react';
import type {User} from 'firebase/auth';
import {firebaseServices} from '../../lib/firebase';
export default function PersonalLinkPanel({staff,studentNumber}:{staff:User;studentNumber:string}){
 const [busy,setBusy]=useState(false),[link,setLink]=useState(''),[message,setMessage]=useState('');
 async function change(action:'issue'|'revoke'){
  if(busy||!window.confirm(action==='issue'?'สร้างลิงก์ส่วนตัวของนักเรียนคนนี้? ลิงก์เดิมจะหมดอายุทันที':'ยกเลิกลิงก์ส่วนตัวของนักเรียนคนนี้?'))return;
  setBusy(true);setLink('');setMessage('');
  try{const token=await staff.getIdToken();if(firebaseServices().auth.currentUser?.uid!==staff.uid)throw Error();const r=await fetch('/api/student/personal-link',{method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({studentNumber,action}),cache:'no-store'});if(!r.ok||firebaseServices().auth.currentUser?.uid!==staff.uid)throw Error();const result=await r.json();if(action==='issue'&&typeof result.token==='string'&&/^[a-f0-9]{64}$/.test(result.token)){setLink(window.location.origin+'/student/link#'+result.token);setMessage('สร้างลิงก์แล้ว ส่งให้นักเรียนคนนี้เป็นการส่วนตัวเท่านั้น')}else if(result.revoked===true)setMessage('ยกเลิกลิงก์แล้ว');else throw Error()}catch{setMessage('ดำเนินการไม่ได้ ตรวจสอบสิทธิ์และช่วงเวลาเปิด (บันทึกช่วงเวลาใหม่ก่อนทดสอบ)')}finally{setBusy(false)}
 }
 return <section><h2>ลิงก์ดูคะแนนส่วนตัว · Staging</h2><p>เด็กไม่ต้องกรอกรหัสผ่านหรือสร้างบัญชี ผู้ที่ได้รับลิงก์สามารถดูคะแนนได้ จึงต้องส่งเป็นการส่วนตัวเท่านั้น</p><button disabled={busy} type="button" onClick={()=>void change('issue')}>สร้างลิงก์ส่วนตัว</button><button disabled={busy} type="button" onClick={()=>void change('revoke')}>ยกเลิกลิงก์</button>{link&&<><label>ลิงก์ส่วนตัว<input readOnly value={link} onFocus={e=>e.currentTarget.select()}/></label><button type="button" onClick={()=>void navigator.clipboard.writeText(link).then(()=>setMessage('คัดลอกแล้ว')).catch(()=>setMessage('คัดลอกลิงก์จากช่องด้านบน'))}>คัดลอกลิงก์</button></>}<p role="status">{message}</p></section>
}
