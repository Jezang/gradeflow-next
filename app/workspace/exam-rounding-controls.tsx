'use client';
import {ROUNDING_LABELS,validRounding,type RoundingPolicy,type RoundingMode} from '../../lib/score-rounding';
export default function ExamRoundingControls({policy,onChange}:{policy:RoundingPolicy;onChange:(value:RoundingPolicy)=>void}){
 return <div className="filters"><label>วิธีปัดคะแนน<select value={policy.mode} onChange={e=>onChange({...policy,mode:e.target.value as RoundingMode})}>{Object.entries(ROUNDING_LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
 {policy.mode!=='exact'&&<label>ทศนิยมหลังปัด<select value={policy.decimals} onChange={e=>onChange({...policy,decimals:Number(e.target.value)})}><option value={0}>จำนวนเต็ม</option><option value={1}>1 ตำแหน่ง</option><option value={2}>2 ตำแหน่ง</option></select></label>}
 {policy.mode==='custom'&&<label>เศษขั้นต่ำที่ปัดขึ้น (0–1)<input type="number" min="0.01" max="1" step="0.01" value={Number.isFinite(policy.threshold)?policy.threshold:''} onChange={e=>onChange({...policy,threshold:e.target.value===''?NaN:Number(e.target.value)})}/></label>}
 {!validRounding(policy)&&<p role="alert">เกณฑ์ปัดไม่ถูกต้อง</p>}<small>ปัดหลังแปลงคะแนนเต็มแล้ว · เช่น จำนวนเต็มและจุดปัด 0.75: 17.74 → 17, 17.75 → 18 · ไม่เกินคะแนนเต็ม · ไม่เปลี่ยนช่องว่างเป็น 0</small></div>
}
