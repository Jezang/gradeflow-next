import {readFileSync,statSync,writeFileSync} from 'node:fs';
import {applicationDefault,initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {
  MAX_RECOVERY_BYTES,exportRecovery,convertLegacyRecovery,previewRecovery,applyRecovery,rollbackRecovery,auditRecoverySet,
} from './recovery-v2.mjs';
import {MAX_SEALED_BYTES,readRecoveryKey,generateRecoveryKey,sealRecoveryArchive,openRecoveryArchive} from './recovery-v2-sealed.mjs';

import {discoverRecoveryScope} from './recovery-scope.mjs';

const [command,project,file,arg,...extra] = process.argv.slice(2);
const read = (path,limit = MAX_RECOVERY_BYTES) => {
  const info = statSync(path);
  if (!info.isFile() || info.size > limit) throw Error('Invalid input file');
  const bytes = readFileSync(path);
  if (bytes.length > limit) throw Error('Input exceeds size limit');
  return JSON.parse(bytes.toString('utf8'));
};
const save = (path,value) => writeFileSync(path,JSON.stringify(value),{flag:'wx',mode:0o600});
let key;
try {
  if (command === 'generate-key') {
    if (!project || file || arg || extra.length) throw Error('Invalid key invocation');
    generateRecoveryKey(project);
  } else if (command==='discover-scope') {
    if (!/^[a-z][a-z0-9-]{4,62}$/.test(project??'')||!file||arg||extra.length)throw Error('Invalid scope invocation');
    const emulator=process.env.FIRESTORE_EMULATOR_HOST;
    if(emulator){
      if(!/^(127\\.0\\.0\\.1|localhost):\\d{1,5}$/.test(emulator)||!project.startsWith('demo-'))throw Error('Invalid emulator target');
    }else if(process.env.GRADEFLOW_RECOVERY_SCOPE_PROJECT!==project){
      throw Error('Explicitly confirm the hosted read target');
    }
    const db=getFirestore(initializeApp(emulator?{projectId:project}:{projectId:project,credential:applicationDefault()}));
    try{
      const {paths,...summary}=await discoverRecoveryScope(db);
      if(!paths.length)throw Error('Empty recovery scope');
      save(file,paths);
      console.log(JSON.stringify(summary));
    }finally{await db.terminate()}
  } else if (command==='audit-encrypted-set') {
    if (!/^[a-z][a-z0-9-]{4,62}$/.test(project??'')||!file||!arg||extra.length)throw Error('Invalid set audit invocation');
    key=readRecoveryKey(process.env.GRADEFLOW_RECOVERY_KEY_FILE);
    const scope=read(file),files=read(arg,64*1024);
    if(!Array.isArray(files)||!files.length||files.length>40||
       new Set(files).size!==files.length||files.some(path=>typeof path!=='string'||!path))throw Error('Invalid archive list');
    const archives=files.map(path=>openRecoveryArchive(read(path,MAX_SEALED_BYTES),project,key));
    const summary=auditRecoverySet(project,scope,archives);
    console.log(JSON.stringify(summary));
    if(!summary.scopeMatches||summary.incompleteAcademicRows||summary.accountInventoryIssues)process.exitCode=1;
  } else {
    const encrypted=typeof command==='string'&&command.endsWith('-encrypted');
    const action=encrypted?command.slice(0,-10):command;
    if (!/^[a-z][a-z0-9-]{4,62}$/.test(project ?? '') || !file || extra.length ||
        !['export','convert','preview','apply','rollback'].includes(action) ||
        (encrypted&&action==='rollback')) throw Error('Invalid invocation');
    if(encrypted)key=readRecoveryKey(process.env.GRADEFLOW_RECOVERY_KEY_FILE);
    const loadArchive=()=>encrypted?openRecoveryArchive(read(file,MAX_SEALED_BYTES),project,key):read(file);
    const saveArchive=(path,manifest)=>save(path,encrypted?sealRecoveryArchive(manifest,project,key):manifest);
    if (action === 'convert') {
      if (!arg) throw Error('Output file required');
      saveArchive(arg,convertLegacyRecovery(project,read(file)));
    } else {
      const emulator = process.env.FIRESTORE_EMULATOR_HOST;
      if (emulator && (!/^(127\.0\.0\.1|localhost):\d{1,5}$/.test(emulator) || !project.startsWith('demo-'))) {
        throw Error('Invalid emulator target');
      }
      // The draft executable admits hosted reads only. Hosted writes require a reviewed operator entry point.
      if (!emulator && ['apply','rollback'].includes(action)) throw Error('Hosted writes are disabled in this draft');
      const db = getFirestore(initializeApp(emulator ? {projectId:project} : {projectId:project,credential:applicationDefault()}));
      let result;
      try {
        if (action === 'export') {
          if (!arg) throw Error('Output file required');
          saveArchive(arg,await exportRecovery(db,read(file)));
        } else if (action === 'preview') {
          if (!arg) throw Error('Private output file required');
          save(arg,await previewRecovery(db,loadArchive()));
        } else if (action === 'apply') result = await applyRecovery(db,loadArchive(),arg);
        else if (!arg) result = await rollbackRecovery(db,file);
        else throw Error('Unexpected rollback argument');
      } finally {
        await db.terminate();
      }
      if (result) console.log(JSON.stringify(result));
    }
  }
} catch {
  // Keep student IDs, document contents, credentials and provider errors out of terminal and CI logs.
  console.error('Recovery command failed. Check target, input, permissions and fresh preview.');
  process.exitCode = 1;
} finally {
  key?.fill(0);
}
