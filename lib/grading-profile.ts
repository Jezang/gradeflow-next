import {parseCriteria} from './smart-criteria.ts';
import {validRounding,type RoundingPolicy} from './score-rounding.ts';
import {TOTAL_ROUNDING_DEFAULT} from './term-total-preview.ts';
export type GradingProfile={criteria:string;policy:RoundingPolicy;bonusEnabled:boolean};
export type StoredGradingProfile={template:'30-20-30-20';criteria:number[];mode:RoundingPolicy['mode'];decimals:number;thresholdCents:number;bonusEnabled:boolean};
export function defaultGradingProfile():GradingProfile{return {criteria:'80, 75, 70, 65, 60, 55, 50',policy:{...TOTAL_ROUNDING_DEFAULT},bonusEnabled:false}}
export function gradingProfileToStored(p:GradingProfile):StoredGradingProfile{
 const criteria=parseCriteria(p.criteria);
 if(!criteria||!p.criteria.split(',').every(v=>/^\d+(?:\.\d{1,2})?$/.test(v.trim()))||!validRounding(p.policy)||!/^\d+(?:\.\d{1,2})?$/.test(String(p.policy.threshold))||typeof p.bonusEnabled!=='boolean')throw Error('ตรวจสอบเกณฑ์ตัดเกรดและจุดปัด (ทศนิยมไม่เกิน 2 ตำแหน่ง)');
 return {template:'30-20-30-20',criteria:criteria.map(v=>Math.round(v*100)),mode:p.policy.mode,decimals:p.policy.decimals,thresholdCents:Math.round(p.policy.threshold*100),bonusEnabled:p.bonusEnabled};
}
export function gradingProfileFromStored(v:StoredGradingProfile):GradingProfile{
 if(!v||Object.keys(v).length!==6||v.template!=='30-20-30-20'||!Array.isArray(v.criteria)||v.criteria.length!==7||!v.criteria.every(n=>Number.isInteger(n)&&n>0&&n<=10000)||!Number.isInteger(v.thresholdCents)||v.thresholdCents<1||v.thresholdCents>100)throw Error('ข้อมูลเกณฑ์ที่บันทึกไม่ถูกต้อง');
 const p={criteria:v.criteria.map(n=>String(n/100)).join(', '),policy:{mode:v.mode,decimals:v.decimals,threshold:v.thresholdCents/100},bonusEnabled:v.bonusEnabled};gradingProfileToStored(p);return p;
}
export function gradingProfileWritePlan(existing:{revision:number;values:StoredGradingProfile}|null,expectedRevision:number,profile:GradingProfile){
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||(existing?.revision??0)!==expectedRevision||existing&&(!Number.isSafeInteger(existing.revision)||existing.revision<1))throw Error('เกณฑ์ถูกแก้ไขจากอีกหน้าจอ กรุณาโหลดใหม่');
 const values=gradingProfileToStored(profile),before=existing?gradingProfileToStored(gradingProfileFromStored(existing.values)):gradingProfileToStored(defaultGradingProfile());
 if(existing&&JSON.stringify(values)===JSON.stringify(before))return {kind:'unchanged' as const,revision:expectedRevision,values,before};
 return {kind:existing?'update' as const:'create' as const,revision:expectedRevision+1,values,before};
}
