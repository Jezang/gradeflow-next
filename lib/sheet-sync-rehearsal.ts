// Synthetic rehearsal only. No Firebase, Google API, network calls or real score writes.
// Each cell has a simulated revision; Google Sheets does NOT provide this guarantee.
import {decideTwoWay,type Score,type ReviewChoice} from './sheet-two-way.ts';
export type SimCell={score:Score;revision:number;protected:boolean};
export type SimRow={studentId:string;row:number;web:SimCell;sheet:SimCell;baseline?:number};
export type SimSnapshot={scope:string;max:number;rows:SimRow[]};
export type SimOperation={id:string;studentId:string;row:number;destination:ReviewChoice;expectedWeb:SimCell;expectedSheet:SimCell;value:number};
export type SimPlan={kind:'synthetic-sync-plan';scope:string;max:number;operations:SimOperation[]};
export type SimReceipt={id:string;state:'applied'|'blocked'|'unknown'|'not-attempted';reason?:string};
export type SimResult={kind:'synthetic-sync-result';snapshot:SimSnapshot;receipts:SimReceipt[]};
const valid=(x:unknown,max:number):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=max;
function validCell(c:SimCell,max:number){return !!c&&(c.score===null||valid(c.score,max))&&Number.isSafeInteger(c.revision)&&c.revision>=0&&typeof c.protected==='boolean'}
function inspect(s:SimSnapshot){
 if(!s.scope||!Number.isFinite(s.max)||s.max<=0||!s.rows.length||s.rows.length>500)throw Error('Invalid synthetic scope');
 const byId=new Map<string,SimRow>(),positions=new Set<number>();
 for(const r of s.rows){
  if(!r.studentId||!Number.isSafeInteger(r.row)||r.row<5||byId.has(r.studentId)||positions.has(r.row)||!validCell(r.web,s.max)||!validCell(r.sheet,s.max)||(r.baseline!==undefined&&!valid(r.baseline,s.max)))throw Error('Invalid synthetic roster');
  byId.set(r.studentId,r);positions.add(r.row);
 }
 return byId;
}
const equal=(a:SimCell,b:SimCell)=>a.score===b.score&&a.revision===b.revision&&a.protected===b.protected;
export function planSyntheticSync(snapshot:SimSnapshot,choices:Readonly<Record<string,ReviewChoice>>={}):SimPlan{
 const roster=inspect(snapshot),operations:SimOperation[]=[];
 for(const id of Object.keys(choices))if(!roster.has(id))throw Error('Unknown choice');
 for(const r of snapshot.rows){
  const d=decideTwoWay({web:r.web.score,sheet:r.sheet.score,webSubmitted:r.web.score!==null,formula:r.web.protected||r.sheet.protected,max:snapshot.max,baseline:r.baseline});
  const choice=Object.hasOwn(choices,r.studentId)?choices[r.studentId]:undefined;
  if(choice!==undefined&&(d.state!=='conflict'||(choice!=='web'&&choice!=='sheet')))throw Error('Invalid conflict choice');
  const destination:ReviewChoice|undefined=d.state==='toWeb'?'web':d.state==='toSheet'?'sheet':choice==='web'?'sheet':choice==='sheet'?'web':undefined;
  if(!destination)continue;
  const value=r[destination==='web'?'sheet':'web'].score;
  if(!valid(value,snapshot.max))throw Error('Cannot write blank');
  operations.push({id:JSON.stringify([snapshot.scope,r.studentId,r.row,destination,r.web.revision,r.sheet.revision,r.web.score,r.sheet.score,value]),studentId:r.studentId,row:r.row,destination,expectedWeb:{...r.web},expectedSheet:{...r.sheet},value});
 }
 return {kind:'synthetic-sync-plan',scope:snapshot.scope,max:snapshot.max,operations};
}
export function rehearseSyntheticSync(plan:SimPlan,latest:SimSnapshot,confirmed:boolean,options:{failAt?:number;unknownAt?:number;previous?:readonly SimReceipt[]}={}):SimResult{
 if(!confirmed||plan.kind!=='synthetic-sync-plan'||plan.scope!==latest.scope||plan.max!==latest.max||plan.operations.length>500)throw Error('Confirmation or scope mismatch');
 const snapshot:SimSnapshot=structuredClone(latest),roster=inspect(snapshot);
 const receipts:SimReceipt[]=[],seen=new Set<string>(),students=new Set<string>();
 for(const op of plan.operations){
  const source=op.destination==='web'?'sheet':'web';
  const target=op.destination==='web'?'expectedWeb':'expectedSheet';
  const sourceCell=source==='web'?op.expectedWeb:op.expectedSheet;
  if((op.destination!=='web'&&op.destination!=='sheet')||!roster.has(op.studentId)||seen.has(op.id)||students.has(op.studentId)||!validCell(op.expectedWeb,plan.max)||!validCell(op.expectedSheet,plan.max)||op.expectedWeb.protected||op.expectedSheet.protected||!valid(op.value,plan.max)||sourceCell.score!==op.value||op[target].score===op.value||op.id!==JSON.stringify([plan.scope,op.studentId,op.row,op.destination,op.expectedWeb.revision,op.expectedSheet.revision,op.expectedWeb.score,op.expectedSheet.score,op.value]))throw Error('Invalid operation');
  seen.add(op.id);students.add(op.studentId);
 }
 const prior=new Map((options.previous??[]).map(r=>[r.id,r]));
 let stopped=false;
 for(let i=0;i<plan.operations.length;i++){
  const op=plan.operations[i],r=roster.get(op.studentId)!;
  const record=(state:SimReceipt['state'],reason?:string)=>receipts.push({id:op.id,state,...(reason?{reason}:{})});
  if(stopped){record('not-attempted');continue}
  const earlier=prior.get(op.id);
  // Never retry an ambiguous or already applied operation from an unverified receipt.
  if(earlier?.state==='applied'||earlier?.state==='unknown'){record('blocked','reconcile previous attempt');stopped=true;continue}
  if(r.row!==op.row||!equal(r.web,op.expectedWeb)||!equal(r.sheet,op.expectedSheet)||r.web.protected||r.sheet.protected){record('blocked','snapshot changed');stopped=true;continue}
  if(options.failAt===i){record('blocked','simulated failure before write');stopped=true;continue}
  r[op.destination]={...r[op.destination],score:op.value,revision:r[op.destination].revision+1};
  if(options.unknownAt===i){record('unknown','simulated lost acknowledgement');stopped=true;continue}
  record('applied');
 }
 return {kind:'synthetic-sync-result',snapshot,receipts};
}
