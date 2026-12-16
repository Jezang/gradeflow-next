// Browser recovery stores scope and operation ID only, never student IDs,
// scores, prior revisions, file contents or authentication tokens.
import type {ImportScope,ServerImport} from './v1-score-import-server-emulator';
export type ImportMarker=ImportScope&{operationId:string};
const id=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,180}$/.test(v)&&!/^__.*__$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
export function markerFor(p:ImportMarker):ImportMarker{
 const {courseId,workId,roomId,subjectId,termId,maxScore,operationId}=p;
 if(![courseId,workId,roomId,subjectId,termId].every(id)||!uuid(operationId)||!Number.isFinite(maxScore)||maxScore<=0||maxScore>1000)throw Error('invalid marker');
 return {courseId,workId,roomId,subjectId,termId,maxScore,operationId};
}
export function serializeImportMarker(uid:string,p:ImportMarker){
 if(!id(uid))throw Error('invalid marker actor');
 return JSON.stringify({version:2,uid,marker:markerFor(p)});
}
export function parseImportMarker(raw:string|null,uid:string):ImportMarker|null{
 if(raw===null)return null;
 if(raw.length>4096||!id(uid))throw Error('invalid marker');
 const e=JSON.parse(raw);
 if(!e||e.version!==2||e.uid!==uid||Object.keys(e).length!==3||!e.marker||Object.keys(e.marker).length!==7)throw Error('invalid marker');
 const m=markerFor(e.marker);
 if(Object.keys(m).some(k=>!Object.prototype.hasOwnProperty.call(e.marker,k)))throw Error('invalid marker');
 return m;
}
export function readRecoveredImport(value:unknown):ServerImport{
 if(!value||typeof value!=='object')throw Error('invalid recovered payload');
 const p=value as ServerImport;
 markerFor(p);
 if(!Array.isArray(p.rows)||p.rows.length<1||p.rows.length>50||typeof p.allowUpdates!=='boolean')throw Error('invalid recovered payload');
 return p;
}
export function importBrowserMode(mode:string|undefined,emulatorFlag:string|undefined,productionFlag:string|undefined){
 return mode==='emulator'&&emulatorFlag==='true'?'emulator':mode==='production'&&productionFlag==='true'?'production':null;
}
