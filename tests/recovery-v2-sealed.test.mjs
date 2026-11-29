import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,chmodSync,symlinkSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {convertLegacyRecovery,auditRecoverySet} from '../scripts/recovery-v2.mjs';
import {generateRecoveryKey,readRecoveryKey,sealRecoveryArchive,openRecoveryArchive} from '../scripts/recovery-v2-sealed.mjs';

const project='demo-gradeflow-sealed';
const legacy={format:'gradeflow-firestore-v1',project,rows:[{path:'students/fake123',data:{name:'Synthetic private name',code:'000123',active:true}}]};
const fixture=()=>convertLegacyRecovery(project,legacy);
const changeByte=value=>{const data=Buffer.from(value,'base64');data[0]^=1;return data.toString('base64')};

test('authenticated encrypted recovery archive conceals records and uses fresh nonces',()=>{
 const manifest=fixture(),key=randomBytes(32);
 try{
  const a=sealRecoveryArchive(manifest,project,key),b=sealRecoveryArchive(manifest,project,key);
  assert.notEqual(a.nonce,b.nonce);
  assert.notEqual(a.ciphertext,b.ciphertext);
  assert.doesNotMatch(JSON.stringify(a),/Synthetic private name|fake123|000123|demo-gradeflow-sealed/);
  assert.deepEqual(openRecoveryArchive(a,project,key),manifest);
  assert.deepEqual(openRecoveryArchive(b,project,key),manifest);
 }finally{key.fill(0)}
});

test('sealed archive rejects wrong key, wrong project, corruption, extra fields and invalid encoding',()=>{
 const manifest=fixture(),key=randomBytes(32),wrong=randomBytes(32);
 try{
  const sealed=sealRecoveryArchive(manifest,project,key);
  assert.throws(()=>openRecoveryArchive(sealed,project,wrong));
  assert.throws(()=>openRecoveryArchive(sealed,'demo-other-project',key));
  for(const field of ['nonce','ciphertext','tag']){
   assert.throws(()=>openRecoveryArchive({...sealed,[field]:changeByte(sealed[field])},project,key));
  }
  assert.throws(()=>openRecoveryArchive({...sealed,format:'unknown'},project,key));
  assert.throws(()=>openRecoveryArchive({...sealed,extra:'field'},project,key));
  assert.throws(()=>openRecoveryArchive({...sealed,nonce:sealed.nonce+' '},project,key));
  assert.throws(()=>openRecoveryArchive(sealed,project,Buffer.alloc(31)));
  const tampered=structuredClone(manifest);tampered.rows[0].data.name='Different';
  assert.throws(()=>sealRecoveryArchive(tampered,project,key));
 }finally{key.fill(0);wrong.fill(0)}
});

test('key files are exclusive, private, exact-length and reject symlinks',()=>{
 const dir=mkdtempSync(join(tmpdir(),'gradeflow-sealed-'));
 try{
  const path=join(dir,'key'),link=join(dir,'link');
  generateRecoveryKey(path);
  assert.equal(statSync(path).mode&0o777,0o600);
  const key=readRecoveryKey(path);
  try{
   assert.equal(key.length,32);
   assert.throws(()=>generateRecoveryKey(path));
   assert.deepEqual(readFileSync(path),key);
  }finally{key.fill(0)}
  symlinkSync(path,link);
  assert.throws(()=>readRecoveryKey(link));
  chmodSync(path,0o644);
  assert.throws(()=>readRecoveryKey(path));
  chmodSync(path,0o600);
  writeFileSync(path,Buffer.alloc(31));
  assert.throws(()=>readRecoveryKey(path));
 }finally{rmSync(dir,{recursive:true,force:true})}
});

test('encrypted CLI conversion writes a private archive without a plaintext intermediate and refuses hosted apply',()=>{
 const dir=mkdtempSync(join(tmpdir(),'gradeflow-encrypted-cli-'));
 const keyPath=join(dir,'key'),input=join(dir,'reviewed-input.json'),out=join(dir,'sealed.json');
 const cli=(...args)=>spawnSync(process.execPath,['--experimental-strip-types','--disable-warning=ExperimentalWarning','scripts/recovery-v2-cli.mjs',...args],{
  encoding:'utf8',env:{...process.env,FIRESTORE_EMULATOR_HOST:'',GRADEFLOW_RECOVERY_KEY_FILE:keyPath},
 });
 try{
  assert.equal(cli('generate-key',keyPath).status,0);
  writeFileSync(input,JSON.stringify(legacy),{mode:0o600});
  const result=cli('convert-encrypted',project,input,out);
  assert.equal(result.status,0,result.stderr);
  assert.equal(statSync(out).mode&0o777,0o600);
  const sealed=JSON.parse(readFileSync(out,'utf8'));
  assert.doesNotMatch(JSON.stringify(sealed),/Synthetic private name/);
  const key=readRecoveryKey(keyPath);
  try{assert.deepEqual(openRecoveryArchive(sealed,project,key).rows,legacy.rows)}finally{key.fill(0)}
  assert.notEqual(cli('convert-encrypted',project,input,out).status,0);
  assert.notEqual(cli('apply-encrypted',project,out,'a'.repeat(64)).status,0);
 }finally{rmSync(dir,{recursive:true,force:true})}
});


test('recovery-set audit detects missing, unexpected, duplicate and inconsistent scope without claiming a complete recovery point',()=>{
 const a=fixture(),p=a.rows[0].path;
 const b=convertLegacyRecovery(project,{...legacy,rows:[{path:'rooms/fake-room',data:{name:'Room',active:true}}]});
 const q=b.rows[0].path;
 const exact=auditRecoverySet(project,[p,q],[a,b]);
 assert.equal(exact.scopeMatches,true);
 assert.equal(exact.covered,2);
 assert.equal(exact.unitsWithLegacySource,2);
 assert.equal(exact.reviewRequired,true);
 assert.equal(exact.fullRecoveryPointVerified,false);
 const missing=auditRecoverySet(project,[p,q],[a]);
 assert.equal(missing.missing,1);
 assert.equal(missing.scopeMatches,false);
 const extra=auditRecoverySet(project,[p],[a,b]);
 assert.equal(extra.unexpected,1);
 assert.throws(()=>auditRecoverySet(project,[p],[a,a]),/Duplicate/);
 const changed=convertLegacyRecovery(project,{...legacy,rows:[{path:p,data:{...legacy.rows[0].data,name:'Changed'}}]});
 const conflict=auditRecoverySet(project,[p],[a,changed]);
 assert.equal(conflict.conflictingRows,1);
 assert.equal(conflict.scopeMatches,false);
 const incomplete=convertLegacyRecovery(project,{...legacy,rows:[{path:'teachingAssignments/course/roster/fake123',data:{studentId:'fake123'}}]});
 assert.equal(auditRecoverySet(project,[incomplete.rows[0].path],[incomplete]).incompleteAcademicRows,1);
 assert.throws(()=>auditRecoverySet(project,[p,p],[a]));
 assert.throws(()=>auditRecoverySet(project,['studentPortalLoginVerifiers/secret'],[a]));
 assert.throws(()=>auditRecoverySet('demo-other-project',[p],[a]));
});

test('offline set-audit CLI verifies two encrypted units and does not emit individual document paths',()=>{
 const dir=mkdtempSync(join(tmpdir(),'gradeflow-set-audit-'));
 const keyPath=join(dir,'key'),scope=join(dir,'scope.json'),list=join(dir,'list.json');
 try{
  generateRecoveryKey(keyPath);
  const key=readRecoveryKey(keyPath);
  const a=fixture(),b=convertLegacyRecovery(project,{...legacy,rows:[{path:'rooms/private-room',data:{name:'Synthetic room'}}]});
  const files=[join(dir,'first.json'),join(dir,'second.json')];
  try{
   for(const [index,manifest] of [a,b].entries())writeFileSync(files[index],JSON.stringify(sealRecoveryArchive(manifest,project,key)),{mode:0o600});
  }finally{key.fill(0)}
  writeFileSync(scope,JSON.stringify([a.rows[0].path,b.rows[0].path]),{mode:0o600});
  writeFileSync(list,JSON.stringify(files),{mode:0o600});
  const run=()=>spawnSync(process.execPath,['--experimental-strip-types','--disable-warning=ExperimentalWarning','scripts/recovery-v2-cli.mjs','audit-encrypted-set',project,scope,list],{
   encoding:'utf8',env:{...process.env,GRADEFLOW_RECOVERY_KEY_FILE:keyPath},
  });
  const result=run();
  assert.equal(result.status,0,result.stderr);
  assert.equal(JSON.parse(result.stdout).covered,2);
  assert.equal(JSON.parse(result.stdout).fullRecoveryPointVerified,false);
  assert.doesNotMatch(result.stdout,/fake123|private-room|Synthetic room/);
  writeFileSync(list,JSON.stringify([files[0]]));
  const incomplete=run();
  assert.equal(incomplete.status,1);
  assert.equal(JSON.parse(incomplete.stdout).missing,1);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
