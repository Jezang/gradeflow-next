export const ROUNDING_LABELS={nearest:'ตามหลักคณิตศาสตร์',up:'ปัดขึ้น',down:'ปัดลง',custom:'กำหนดจุดปัดขึ้นเอง',exact:'ไม่ปัด (คงค่าหลังแปลง)'} as const;
export type RoundingMode=keyof typeof ROUNDING_LABELS;
export type RoundingPolicy={mode:RoundingMode;decimals:number;threshold:number};
export const DEFAULT_ROUNDING:RoundingPolicy={mode:'nearest',decimals:2,threshold:0.5};
export function validRounding(p:RoundingPolicy){
 return Object.hasOwn(ROUNDING_LABELS,p.mode)&&[0,1,2].includes(p.decimals)&&Number.isFinite(p.threshold)&&p.threshold>0&&p.threshold<=1;
}
// Exact decimal rational arithmetic for rounding; avoids 1.005 and ceil/floor
// artifacts due to binary floating point. Inputs remain bounded finite numbers.
function fraction(n:number):[bigint,bigint]{
 const [mantissa,exponent='0']=n.toString().split('e');
 const [whole,decimal='']=mantissa.split('.');
 const shift=Number(exponent)-decimal.length;
 const digits=BigInt(whole+decimal),ten=BigInt(10);
 return shift>=0?[digits*ten**BigInt(shift),BigInt(1)]:[digits,ten**BigInt(-shift)];
}
export function convertExamScore(raw:number,rawMax:number,targetMax:number,policy:RoundingPolicy){
 if(!validRounding(policy)||![raw,rawMax,targetMax].every(Number.isFinite)||rawMax<=0||targetMax<=0||raw<0||raw>rawMax||rawMax>10000||targetMax>10000)throw Error('คะแนนหรือเกณฑ์ปัดไม่ถูกต้อง');
 const converted=rawMax===targetMax?raw:raw/rawMax*targetMax;
 if(policy.mode==='exact')return Math.min(targetMax,converted);
 const [a,b]=fraction(raw),[c,d]=fraction(rawMax),[e,f]=fraction(targetMax),scale=10**policy.decimals;
 const num=a*d*e*BigInt(scale),den=b*c*f,q=num/den,r=num%den;
 let increment=false;
 if(policy.mode==='up')increment=r>BigInt(0);
 if(policy.mode==='nearest'||policy.mode==='custom'){
  const [t,u]=fraction(policy.mode==='nearest'?0.5:policy.threshold);
  increment=r*u>=den*t;
 }
 return Math.min(targetMax,Number(q+(increment?BigInt(1):BigInt(0)))/scale);
}
