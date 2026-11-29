import {readFileSync,statSync,writeFileSync} from 'node:fs';
import {applicationDefault,initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {
  MAX_RECOVERY_BYTES,exportRecovery,convertLegacyRecovery,previewRecovery,applyRecovery,rollbackRecovery,
} from './recovery-v2.mjs';

const [command,project,file,arg,...extra] = process.argv.slice(2);
const read = (path,limit = MAX_RECOVERY_BYTES) => {
  const info = statSync(path);
  if (!info.isFile() || info.size > limit) throw Error('Invalid input file');
  const bytes = readFileSync(path);
  if (bytes.length > limit) throw Error('Input exceeds size limit');
  return JSON.parse(bytes.toString('utf8'));
};
const save = (path,value) => writeFileSync(path,JSON.stringify(value),{flag:'wx',mode:0o600});

try {
  if (!/^[a-z][a-z0-9-]{4,62}$/.test(project ?? '') || !file || extra.length ||
      !['export','convert','preview','apply','rollback'].includes(command)) throw Error('Invalid invocation');
  if (command === 'convert') {
    if (!arg) throw Error('Output file required');
    save(arg,convertLegacyRecovery(project,read(file)));
  } else {
    const emulator = process.env.FIRESTORE_EMULATOR_HOST;
    if (emulator && (!/^(127\.0\.0\.1|localhost):\d{1,5}$/.test(emulator) || !project.startsWith('demo-'))) {
      throw Error('Invalid emulator target');
    }
    // The draft executable admits hosted reads only. Hosted writes require a reviewed operator entry point.
    if (!emulator && ['apply','rollback'].includes(command)) throw Error('Hosted writes are disabled in this draft');
    const db = getFirestore(initializeApp(emulator ? {projectId:project} : {projectId:project,credential:applicationDefault()}));
    let result;
    try {
      if (command === 'export') {
        if (!arg) throw Error('Output file required');
        save(arg,await exportRecovery(db,read(file)));
      } else if (command === 'preview') {
        if (!arg) throw Error('Private output file required');
        save(arg,await previewRecovery(db,read(file)));
      } else if (command === 'apply') result = await applyRecovery(db,read(file),arg);
      else if (!arg) result = await rollbackRecovery(db,file);
      else throw Error('Unexpected rollback argument');
    } finally {
      await db.terminate();
    }
    if (result) console.log(JSON.stringify(result));
  }
} catch {
  // Keep student IDs, document contents, credentials and provider errors out of terminal and CI logs.
  console.error('Recovery command failed. Check target, input, permissions and fresh preview.');
  process.exitCode = 1;
}
