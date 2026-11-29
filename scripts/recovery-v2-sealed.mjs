import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {constants,openSync,fstatSync,readFileSync,closeSync,writeFileSync} from 'node:fs';
import {MAX_RECOVERY_BYTES,validateManifest} from './recovery-v2.mjs';

const FORMAT='gradeflow-recovery-sealed-v1';
const AAD=Buffer.from(FORMAT+':aes-256-gcm','utf8');
export const MAX_SEALED_BYTES=Math.ceil(MAX_RECOVERY_BYTES/3)*4+512;
const keyCheck=key=>{
 if(!Buffer.isBuffer(key)||key.length!==32)throw Error('A 32-byte recovery key is required');
};
const base64=(value,max,exact)=>{
 if(typeof value!=='string'||value.length>Math.ceil(max/3)*4||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(value))throw Error('Invalid sealed archive');
 const bytes=Buffer.from(value,'base64');
 if(bytes.length>max||bytes.toString('base64')!==value||(exact!==undefined&&bytes.length!==exact))throw Error('Invalid sealed archive');
 return bytes;
};

// Keys stay outside the archive and repository. Never accept key material via CLI arguments.
export function readRecoveryKey(path){
 if(typeof path!=='string'||!path)throw Error('Recovery key file required');
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const info=fstatSync(fd);
  if(!info.isFile()||info.size!==32||(info.mode&0o077)!==0||
     (typeof process.getuid==='function'&&info.uid!==process.getuid()))throw Error('Private owner-only key file required');
  const key=readFileSync(fd);
  keyCheck(key);
  return key;
 }finally{closeSync(fd)}
}

export function generateRecoveryKey(path){
 if(typeof path!=='string'||!path)throw Error('Recovery key destination required');
 const key=randomBytes(32);
 try{writeFileSync(path,key,{flag:'wx',mode:0o600})}finally{key.fill(0)}
}

export function sealRecoveryArchive(raw,project,key){
 keyCheck(key);
 const manifest=validateManifest(raw,project);
 const plaintext=Buffer.from(JSON.stringify(manifest),'utf8');
 if(plaintext.length>MAX_RECOVERY_BYTES){plaintext.fill(0);throw Error('Archive exceeds limit')}
 try{
  const nonce=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key,nonce,{authTagLength:16});
  cipher.setAAD(AAD);
  const ciphertext=Buffer.concat([cipher.update(plaintext),cipher.final()]);
  return {format:FORMAT,nonce:nonce.toString('base64'),ciphertext:ciphertext.toString('base64'),tag:cipher.getAuthTag().toString('base64')};
 }finally{plaintext.fill(0)}
}

export function openRecoveryArchive(sealed,project,key){
 keyCheck(key);
 if(!sealed||Object.getPrototypeOf(sealed)!==Object.prototype||
    Object.keys(sealed).sort().join(',')!=='ciphertext,format,nonce,tag'||sealed.format!==FORMAT)throw Error('Invalid sealed archive');
 const nonce=base64(sealed.nonce,12,12),tag=base64(sealed.tag,16,16);
 const ciphertext=base64(sealed.ciphertext,MAX_RECOVERY_BYTES);
 if(!ciphertext.length)throw Error('Invalid sealed archive');
 const decipher=createDecipheriv('aes-256-gcm',key,nonce,{authTagLength:16});
 decipher.setAAD(AAD);
 decipher.setAuthTag(tag);
 let partial,plaintext;
 try{
  partial=decipher.update(ciphertext);
  plaintext=Buffer.concat([partial,decipher.final()]);
  return validateManifest(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plaintext)),project);
 }finally{partial?.fill(0);plaintext?.fill(0)}
}
