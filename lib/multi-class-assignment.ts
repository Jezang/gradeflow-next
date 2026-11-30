export type CourseRow={id:string;data:{active?:unknown;subjectId?:unknown;termId?:unknown;teacherUid?:unknown;roomId?:unknown}};
export const MAX_ASSIGNMENT_ROOMS=50;
/** Keep one explicit teacher, subject and term; never infer a duplicate room's course. */
export function assignmentTargets(rows:readonly CourseRow[], anchor:CourseRow, actor:string, isAdmin:boolean){
 const a=anchor.data;
 if(a.active!==true||typeof a.subjectId!=='string'||!a.subjectId||typeof a.termId!=='string'||!a.termId||typeof a.teacherUid!=='string'||!a.teacherUid||(!isAdmin&&a.teacherUid!==actor))return [];
 const scoped=rows.filter(r=>r.data.active===true&&r.data.subjectId===a.subjectId&&r.data.termId===a.termId&&r.data.teacherUid===a.teacherUid&&typeof r.data.roomId==='string'&&r.data.roomId);
 const counts=new Map<unknown,number>();
 for(const r of scoped)counts.set(r.data.roomId,(counts.get(r.data.roomId)??0)+1);
 return scoped.filter(r=>counts.get(r.data.roomId)===1).sort((x,y)=>String(x.data.roomId).localeCompare(String(y.data.roomId),'th',{numeric:true}));
}
export function assignmentDraft(title:string,rawScore:string){
 const name=title.trim(),maxScore=Number(rawScore);
 if(!name||name.length>160||!rawScore.trim()||!Number.isFinite(maxScore)||maxScore<=0||maxScore>1000)throw Error('กรุณาระบุชื่องานและคะแนนเต็มให้ถูกต้อง');
 return {title:name,maxScore};
}
export function validateAssignmentSelection(ids:readonly string[], targets:readonly CourseRow[]){
 if(ids.length===0||ids.length>MAX_ASSIGNMENT_ROOMS||new Set(ids).size!==ids.length||ids.some(id=>!targets.some(t=>t.id===id)))throw Error('กรุณาเลือกห้องที่ได้รับสิทธิ์ ไม่เกิน '+MAX_ASSIGNMENT_ROOMS+' ห้องต่อครั้ง');
 return ids.map(id=>targets.find(t=>t.id===id)!);
}
/** Retrying one operation must never change existing work metadata or grades. */
export function matchesCreatedAssignment(data:Record<string,unknown>,draft:{title:string;maxScore:number},actor:string){
 return data.active===true&&data.createdBy===actor&&data.title===draft.title&&data.maxScore===draft.maxScore;
}
