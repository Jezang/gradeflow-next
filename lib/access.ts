export type Role='super_admin'|'admin'|'teacher';

export function authorizedRole(p:Record<string,unknown>|undefined):Role|null{
 return p?.active===true&&(p.role==='super_admin'||p.role==='admin'||p.role==='teacher')?p.role:null;
}

export type TeacherAllowlist={
 enforced:boolean;
 configInvalid:boolean;
 domains:string[];
 emails:string[];
 invalidEntries:string[];
};

export type AllowlistCheckResult={
 allowed:boolean;
 normalizedEmail:string|null;
 reason:
  |'allowlist-not-configured'
  |'allowlist-config-invalid'
  |'email-allowlisted'
  |'domain-allowlisted'
  |'invalid-email'
  |'domain-not-allowed';
};

export type RoleCapabilities={
 canGradeAssignedCourses:boolean;
 canReadGlobalStudents:boolean;
 canManageMasterRecords:boolean;
 canManageAllCourses:boolean;
 canApproveTeachers:boolean;
 canAccessBackup:boolean;
};

const DOMAIN_PATTERN=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const LOCAL_PART_PATTERN=/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/;

export function normalizeEmail(raw:unknown):string|null{
 if(typeof raw!=='string')return null;
 const trimmed=raw.trim().toLowerCase();
 if(!trimmed||trimmed.length>254||/\s/.test(trimmed))return null;
 const parts=trimmed.split('@');
 if(parts.length!==2)return null;
 const [local,domain]=parts;
 if(!local||!domain||local.startsWith('.')||local.endsWith('.')||local.includes('..'))return null;
 if(!LOCAL_PART_PATTERN.test(local)||!DOMAIN_PATTERN.test(domain))return null;
 return `${local}@${domain}`;
}

export function normalizeDomain(raw:unknown):string|null{
 if(typeof raw!=='string')return null;
 const cleaned=raw.trim().toLowerCase().replace(/^@/,'');
 if(!cleaned||cleaned.length>253||!DOMAIN_PATTERN.test(cleaned))return null;
 return cleaned;
}

export function parseTeacherAllowlist(
 env:Record<string,string|undefined>,
):TeacherAllowlist{
 const rawDomains=(env.NEXT_PUBLIC_TEACHER_ALLOWED_DOMAINS??'').split(',').map(s=>s.trim()).filter(Boolean);
 const rawEmails=(env.NEXT_PUBLIC_TEACHER_ALLOWED_EMAILS??'').split(',').map(s=>s.trim()).filter(Boolean);
 const domains=new Set<string>();
 const emails=new Set<string>();
 const invalidEntries:string[]=[];

 for(const item of rawDomains){
  const d=normalizeDomain(item);
  if(d)domains.add(d);
  else invalidEntries.push(item);
 }
 for(const item of rawEmails){
  const e=normalizeEmail(item);
  if(e)emails.add(e);
  else invalidEntries.push(item);
 }

 const enforced=rawDomains.length>0||rawEmails.length>0;
 const configInvalid=invalidEntries.length>0;
 return {
  enforced,
  configInvalid,
  domains:[...domains].sort(),
  emails:[...emails].sort(),
  invalidEntries,
 };
}

export function isAllowedTeacherEmail(
 rawEmail:unknown,
 allowlist:TeacherAllowlist,
):AllowlistCheckResult{
 const normalizedEmail=normalizeEmail(rawEmail);
 if(!normalizedEmail){
  return {allowed:false,normalizedEmail:null,reason:'invalid-email'};
 }
 if(!allowlist.enforced){
  return {allowed:true,normalizedEmail,reason:'allowlist-not-configured'};
 }
 // 181-B: Fail closed globally if any allowlist configuration entry is invalid (including mixed valid + invalid).
 if(allowlist.configInvalid){
  return {allowed:false,normalizedEmail,reason:'allowlist-config-invalid'};
 }
 if(allowlist.emails.includes(normalizedEmail)){
  return {allowed:true,normalizedEmail,reason:'email-allowlisted'};
 }
 const domain=normalizedEmail.slice(normalizedEmail.indexOf('@')+1);
 if(allowlist.domains.includes(domain)){
  return {allowed:true,normalizedEmail,reason:'domain-allowlisted'};
 }
 return {allowed:false,normalizedEmail,reason:'domain-not-allowed'};
}

export function evaluateTeacherRegistration(input:{
 email:unknown;
 emailVerified:boolean;
 hasExistingProfile:boolean;
 allowlist:TeacherAllowlist;
}):{allowed:boolean;reason:string;requiresOwnerApproval:true}{
 const emailCheck=isAllowedTeacherEmail(input.email,input.allowlist);
 if(!emailCheck.allowed){
  return {allowed:false,reason:emailCheck.reason,requiresOwnerApproval:true};
 }
 if(input.hasExistingProfile){
  return {allowed:false,reason:'profile-already-exists',requiresOwnerApproval:true};
 }
 if(!input.emailVerified){
  return {allowed:false,reason:'email-not-verified',requiresOwnerApproval:true};
 }
 return {allowed:true,reason:'eligible-for-owner-approval',requiresOwnerApproval:true};
}

export function roleCapabilities(role:Role|null):RoleCapabilities{
 if(role==='super_admin'){
  return {
   canGradeAssignedCourses:true,
   canReadGlobalStudents:true,
   canManageMasterRecords:true,
   canManageAllCourses:true,
   canApproveTeachers:true,
   canAccessBackup:true,
  };
 }
 if(role==='admin'){
  return {
   canGradeAssignedCourses:true,
   canReadGlobalStudents:true,
   canManageMasterRecords:true,
   canManageAllCourses:true,
   canApproveTeachers:false,
   canAccessBackup:false,
  };
 }
 if(role==='teacher'){
  return {
   canGradeAssignedCourses:true,
   canReadGlobalStudents:false,
   canManageMasterRecords:false,
   canManageAllCourses:false,
   canApproveTeachers:false,
   canAccessBackup:false,
  };
 }
 return {
  canGradeAssignedCourses:false,
  canReadGlobalStudents:false,
  canManageMasterRecords:false,
  canManageAllCourses:false,
  canApproveTeachers:false,
  canAccessBackup:false,
 };
}

export function evaluateWorkspaceAccess(input:{
 uid:string|null|undefined;
 email:unknown;
 fromCache:boolean;
 profile:Record<string,unknown>|undefined;
 allowlist:TeacherAllowlist;
}):{authorized:boolean;role:Role|null;capabilities:RoleCapabilities;reason:string}{
 if(!input.uid){
  return {authorized:false,role:null,capabilities:roleCapabilities(null),reason:'unauthenticated'};
 }
 if(input.fromCache){
  return {authorized:false,role:null,capabilities:roleCapabilities(null),reason:'cached-profile-untrusted'};
 }
 const role=authorizedRole(input.profile);
 if(!role){
  return {authorized:false,role:null,capabilities:roleCapabilities(null),reason:'profile-inactive-or-unauthorized'};
 }
 // Preserve super_admin break-glass access; enforce allowlist for non-super_admin accounts when configured.
 if(role!=='super_admin'&&input.allowlist.enforced){
  const check=isAllowedTeacherEmail(input.email,input.allowlist);
  if(!check.allowed){
   return {authorized:false,role:null,capabilities:roleCapabilities(null),reason:check.reason};
  }
 }
 return {
  authorized:true,
  role,
  capabilities:roleCapabilities(role),
  reason:'authorized',
 };
}
