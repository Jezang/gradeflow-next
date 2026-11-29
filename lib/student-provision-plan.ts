import {studentLoginAlias} from './student-login-identity.ts';
export type ProvisionStudent={studentId:string;studentNumber:string;active:boolean};
export function planStudentProvision(rows:readonly ProvisionStudent[]){
 const ids=new Set<string>(),aliases=new Set<string>();
 if(rows.length>500)throw Error('Batch too large');
 return rows.filter(r=>r.active===true).map(r=>{
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(r.studentId)||ids.has(r.studentId))throw Error('Invalid or duplicate student identity');
 const alias=studentLoginAlias(r.studentNumber);
 if(aliases.has(alias))throw Error('Duplicate login alias');
 ids.add(r.studentId);aliases.add(alias);
 return {studentId:r.studentId,alias,requiresActivation:true as const};
 });
}

/** Planning only: trusted server callers must recheck ownership in the write transaction.
 * This never issues credentials, creates users or grants access. */
export type ExistingStudentAccount = Readonly<{
 studentId:string;
 alias:string;
 state:'pending'|'active'|'suspended';
}>;
export type StudentOnboardingPlan = Readonly<{
 studentId:string;
 alias:string;
 action:'prepare-pending'|'keep-existing';
}>;

export function planStudentOnboarding(
 rows:readonly ProvisionStudent[],
 existing:readonly ExistingStudentAccount[],
):StudentOnboardingPlan[] {
 const byId=new Map<string,ExistingStudentAccount>();
 const byAlias=new Map<string,ExistingStudentAccount>();
 for(const account of existing){
  if(!/^[A-Za-z0-9_-]{1,128}$/.test(account.studentId)||
    !/^student-[0-9]{1,32}@students\.gradeflow\.invalid$/.test(account.alias)||
    !['pending','active','suspended'].includes(account.state)||
    byId.has(account.studentId)||byAlias.has(account.alias)) {
   throw Error('Ambiguous existing student account');
  }
  byId.set(account.studentId,account);
  byAlias.set(account.alias,account);
 }
 const plans=planStudentProvision(rows);
 return plans.map(({studentId,alias})=>{
  const account=byId.get(studentId);
  const aliasOwner=byAlias.get(alias);
  if((account&&account.alias!==alias)||(aliasOwner&&aliasOwner.studentId!==studentId)) {
   throw Error('Student account identity conflict');
  }
  return {studentId,alias,action:account?'keep-existing':'prepare-pending'};
 });
}
