export type WorkCategory=0|1|2|3|null;
export type StoredWorkCategory={category:WorkCategory};
export function validateWorkCategory(value:unknown):WorkCategory{
 if(value===null||value===0||value===1||value===2||value===3)return value;
 throw Error('หมวดคะแนนไม่ถูกต้อง');
}
export function workCategoryWritePlan(existing:{revision:number;values:StoredWorkCategory}|null,expectedRevision:number,category:WorkCategory){
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision<0||(existing?.revision??0)!==expectedRevision||existing&&(!Number.isSafeInteger(existing.revision)||existing.revision<1))throw Error('หมวดงานถูกแก้ไขจากอีกหน้าจอ กรุณาโหลดใหม่');
 const values={category:validateWorkCategory(category)},before={category:existing?validateWorkCategory(existing.values.category):null};
 if(values.category===before.category)return {kind:'unchanged' as const,revision:expectedRevision,values,before};
 return {kind:existing?'update' as const:'create' as const,revision:expectedRevision+1,values,before};
}
/** Never infer category from title or position; ignore archived mappings, keep new work unassigned. */
export function restoreWorkCategories(ids:readonly string[],saved:Readonly<Record<string,WorkCategory>>){
 if(ids.length>40||new Set(ids).size!==ids.length||ids.some(id=>!id||id.includes('/')||id==='.'||id==='..'))throw Error('รายการงานไม่ถูกต้อง');
 const assignments:Record<string,number>={};
 for(const id of ids){if(!Object.hasOwn(saved,id))continue;const value=validateWorkCategory(saved[id]);if(value!==null)Object.defineProperty(assignments,id,{value,enumerable:true,writable:true,configurable:true})}
 return assignments;
}
export function changedWorkCategories(ids:readonly string[],assignments:Readonly<Record<string,number>>,saved:Readonly<Record<string,WorkCategory>>){
 restoreWorkCategories(ids,saved);
 return ids.filter(id=>validateWorkCategory(Object.hasOwn(assignments,id)?assignments[id]:null)!==validateWorkCategory(Object.hasOwn(saved,id)?saved[id]:null));
}
