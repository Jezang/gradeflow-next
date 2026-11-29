import type {SourceTransaction} from './student-source-transaction';
type Row=Record<string,unknown>;
interface DocumentSnapshot {exists:boolean;data():Row|undefined}
interface QuerySnapshot {docs:readonly {id:string;data():Row}[]}
interface Query {where(field:string,operator:'==',value:string):Query;limit(count:number):Query}
export interface AdminSourceStore {doc(path:string):unknown;collection(path:string):Query}
export interface AdminSourceTransaction {
 getDocument(ref:unknown):Promise<DocumentSnapshot>;
 getDocuments?(refs:readonly unknown[]):Promise<readonly DocumentSnapshot[]>;
 getQuery(query:Query):Promise<QuerySnapshot>;
}
function unpack(snap:DocumentSnapshot):Row|null {
 if(!snap.exists)return null;
 const data=snap.data();if(!data)throw Error('Missing document data');return data;
}
export function adminSourceAdapter(store:AdminSourceStore,tx:AdminSourceTransaction):SourceTransaction{
 // Only the optional read-only transaction batch path memoizes reads. No data
 // crosses transaction boundaries, users, requests or Firebase projects.
 type Pending={path:string;resolve:(row:Row|null)=>void;reject:(error:unknown)=>void};
 const memo=new Map<string,Promise<Row|null>>();
 let queue:Pending[]=[];
 let scheduled=false;
 async function flush(){
  scheduled=false;
  const pending=queue;queue=[];
  for(let i=0;i<pending.length;i+=50){
   const chunk=pending.slice(i,i+50);
   try{
    const snaps=await tx.getDocuments!(chunk.map(item=>store.doc(item.path)));
    if(snaps.length!==chunk.length)throw Error('Invalid document batch');
    const rows=snaps.map(unpack);
    chunk.forEach((item,j)=>item.resolve(rows[j]));
   }catch(error){chunk.forEach(item=>item.reject(error));}
  }
 }
 function getDocument(path:string):Promise<Row|null>{
  if(!tx.getDocuments)return tx.getDocument(store.doc(path)).then(unpack);
  const prior=memo.get(path);if(prior)return prior;
  const promise=new Promise<Row|null>((resolve,reject)=>{
   queue.push({path,resolve,reject});
   if(!scheduled){scheduled=true;queueMicrotask(()=>{void flush()});}
  });
  memo.set(path,promise);return promise;
 }
 return {
 getDocument,
 async queryDocuments(path,filter,limit){if(!Number.isSafeInteger(limit)||limit<1||limit>501)throw Error('Invalid query limit');let query=store.collection(path);if(filter)query=query.where(filter.field,'==',filter.value);const snap=await tx.getQuery(query.limit(limit));if(snap.docs.length>limit)throw Error('Invalid query result');return snap.docs.map(d=>({id:d.id,data:d.data()}))}
 };
}
