import {recoveryPathKind} from './recovery-v2.mjs';

// Only these known collection groups are enumerated. A collection-group query
// also sees orphaned descendants whose parent document no longer exists.
const GROUPS=['students','rooms','subjects','terms','teachingAssignments','roster',
 'work','attendance','submissions','history','assignments','studentPortalOwners',
 'studentPortalBindings','works','courses'];
const ROOTS=new Set(['students','rooms','subjects','terms','teachingAssignments',
 'legacyArchives','studentPortalOwners','studentPortalBindings','studentPortalViews',
 'studentPortalMemberships','studentPortalEnrollments']);
const MAX_SCANNED=12000;

// Inventory only: no document field data, password/verifier reads, or writes.
// The bounded read-only transaction limits scope discovery, not billing; query
// reads still count against quota. Root names are inspected separately.
export async function discoverRecoveryScope(db,{limit=MAX_SCANNED}={}){
 if(!Number.isInteger(limit)||limit<1||limit>MAX_SCANNED)throw Error('Invalid scope discovery limit');
 const roots=await db.listCollections();
 const result=await db.runTransaction(async tx=>{
  const paths=new Set();
  const counts={academic:0,account:0,projection:0};
  let scanned=0,excludedPaths=0;
  for(const name of GROUPS){
   // select() without fields projects document IDs only.
   const query=db.collectionGroup(name).select().limit(limit-scanned+1);
   const snapshot=await tx.get(query);
   scanned+=snapshot.size;
   if(scanned>limit)throw Error('Scope discovery limit exceeded');
   for(const doc of snapshot.docs){
    const path=doc.ref.path,kind=recoveryPathKind(path);
    if(!kind){excludedPaths++;continue}
    if(paths.has(path))throw Error('Unexpected duplicate scope path');
    paths.add(path);counts[kind]++;
   }
  }
  return {paths:[...paths].sort(),counts,scanned,excludedPaths};
 },{readOnly:true});
 return {...result,excludedRootCount:roots.filter(root=>!ROOTS.has(root.id)).length,
  fullRecoveryPointVerified:false};
}
