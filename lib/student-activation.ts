import {randomBytes} from 'node:crypto';
import {hashStudentPassword,verifyStudentPassword} from './student-password.ts';
import {validStudentPassword} from './student-login-identity.ts';

export const activationLifetimeMs=24*60*60*1000;

export type ActivationVerifier=Readonly<{salt:string;hash:string;expiresAt:number}>;

export async function makeStudentActivation(now=Date.now()){
 const code=randomBytes(24).toString('base64url');
 const verifier=await hashStudentPassword(code);
 return {code,record:{...verifier,expiresAt:now+activationLifetimeMs}};
}

/** Validate the initial student-number password only in the activation flow.
 * This never creates a session or changes the ordinary sign-in policy. */
export function parseStudentActivation(input:unknown){
 if(!input||typeof input!=='object'||Array.isArray(input))return null;
 const value=input as Record<string,unknown>;
 const {studentNumber,initialPassword,activationCode,newPassword}=value;
 if(Object.keys(value).length!==4||typeof studentNumber!=='string'||!/^[0-9]{1,32}$/.test(studentNumber)||
  initialPassword!==studentNumber||typeof activationCode!=='string'||!/^[A-Za-z0-9_-]{32}$/.test(activationCode)||
  typeof newPassword!=='string'||!validStudentPassword(studentNumber,newPassword)||newPassword===activationCode)return null;
 return {studentNumber,activationCode,newPassword};
}

export async function verifyStudentActivation(code:string,record:ActivationVerifier|undefined,now=Date.now()){
 if(!/^[A-Za-z0-9_-]{32}$/.test(code))return false;
 const match=await verifyStudentPassword(code,record);
 return match&&!!record&&Number.isSafeInteger(record.expiresAt)&&now<record.expiresAt;
}
