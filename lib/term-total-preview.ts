import {convertExamScore,validRounding,type RoundingPolicy} from './score-rounding.ts';
import {standardCourseCategories} from './smart-criteria.ts';
import type {GradeCategory} from './weighted-grade-preview.ts';
export const TOTAL_ROUNDING_DEFAULT:RoundingPolicy={mode:'exact',decimals:0,threshold:0.5};
export function isStandardCourse(categories:readonly {name:string;weight:string}[]){
 const standard=standardCourseCategories();
 return categories.length===4&&categories.every((c,i)=>c.name.trim()===standard[i].name&&c.weight.trim()!==''&&Number(c.weight)===Number(standard[i].weight));
}
export function parseOptionalBonus(raw:string):number|null{
 const t=raw.trim();if(!t)return 0;
 if(!/^\d+(?:\.\d{1,2})?$/.test(t))return null;
 const n=Number(t);return Number.isFinite(n)&&n>=0&&n<=50?n:null;
}
type Half={base:number|null;requested:number;applied:number|null;total:number|null};
function half(scores:readonly GradeCategory[],bonus:number):Half{
 const valid=scores.every(c=>c.complete&&[c.weight,c.earned,c.possible].every(Number.isFinite)&&c.possible>0&&c.earned>=0&&c.earned<=c.possible);
 if(!valid)return {base:null,requested:bonus,applied:null,total:null};
 const base=Math.min(50,scores.reduce((sum,c)=>sum+c.weight*(c.earned/c.possible),0));
 const applied=Math.min(bonus,Math.max(0,50-base));
 return {base,requested:bonus,applied,total:Math.min(50,base+applied)};
}
export function previewTermTotal(input:{scores:readonly GradeCategory[];percent:number|null;standard:boolean;bonusEnabled:boolean;mid:string;final:string;policy:RoundingPolicy}){
 const {scores,percent,standard,bonusEnabled,policy}=input;
 const invalid=()=>({valid:false,mid:null,final:null,beforeRound:null,rounded:null,original:percent});
 if(!validRounding(policy)||percent!==null&&(!Number.isFinite(percent)||percent<0||percent>100+1e-8))return invalid();
 const midBonus=parseOptionalBonus(bonusEnabled?input.mid:''),finalBonus=parseOptionalBonus(bonusEnabled?input.final:'');
 if(midBonus===null||finalBonus===null||bonusEnabled&&!standard)return invalid();
 if(standard&&(scores.length!==4||scores.some((s,i)=>s.weight!==[30,20,30,20][i])))return invalid();
 const mid=standard?half(scores.slice(0,2),midBonus):null;
 const final=standard?half(scores.slice(2),finalBonus):null;
 const beforeRound=percent===null?null:standard?(mid?.total==null||final?.total==null?null:Math.min(100,mid.total+final.total)):Math.min(100,percent);
 const rounded=beforeRound===null?null:convertExamScore(beforeRound,100,100,policy);
 return {valid:true,mid,final,beforeRound,rounded,original:percent};
}
export function gradeFromTotal(total:number|null,criteria:readonly number[]|null){
 if(total===null||!Number.isFinite(total)||total<0||total>100||!criteria||criteria.length!==7)return null;
 return ['4','3.5','3','2.5','2','1.5','1'][criteria.findIndex(t=>total>=t)]??'0';
}
