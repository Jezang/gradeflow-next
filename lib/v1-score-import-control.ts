import type {Firestore,Transaction} from 'firebase-admin/firestore';
import type {ImportProject} from './v1-score-import-server-emulator.ts';
// A server-only document, default absent/off. Every import transaction reads
// it, so a committed pause conflicts with an in-flight transaction's read.
// No client writes, environment-only bypass or production provisioning here.
export function importControlAllows(data:unknown,project:ImportProject){
 if(!data||typeof data!=='object'||Array.isArray(data))return false;
 const d=data as Record<string,unknown>;
 return d.version===1&&d.project===project&&d.enabled===true&&d.maintenance===false;
}
export async function requireImportControl(db:Firestore,tx:Transaction,project:ImportProject){
 const production=project==='gradeflow-next';
 // Test-only opt-in for existing loopback suites. Production never consults it.
 if(!production&&process.env.V1_SCORE_IMPORT_EMULATOR_CONTROL_REQUIRED!=='true')return;
 if(!production&&(!['demo-gradeflow','demo-gradeflow-import'].includes(project)||!/^127\.0\.0\.1:[1-9]\d{0,4}$/.test(process.env.FIRESTORE_EMULATOR_HOST??'')||process.env.NODE_ENV==='production'||process.env.VERCEL==='1'))throw Error('import maintenance');
 const control=await tx.get(db.doc(production?'portalConfig/v1ScoreImport':'portalConfig/v1SyntheticScoreImport'));
 if(!importControlAllows(control.data(),project))throw Error('import maintenance');
}
