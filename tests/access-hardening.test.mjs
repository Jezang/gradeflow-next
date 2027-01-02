import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
 authorizedRole,
 evaluateTeacherRegistration,
 evaluateWorkspaceAccess,
 isAllowedTeacherEmail,
 normalizeDomain,
 normalizeEmail,
 parseTeacherAllowlist,
 roleCapabilities,
} from '../lib/access.ts';

test('authorizedRole accepts active known roles and rejects inactive or forged roles',()=>{
 assert.equal(authorizedRole({active:true,role:'super_admin'}),'super_admin');
 assert.equal(authorizedRole({active:true,role:'admin'}),'admin');
 assert.equal(authorizedRole({active:true,role:'teacher'}),'teacher');
 assert.equal(authorizedRole({active:false,role:'teacher'}),null);
 assert.equal(authorizedRole({active:'true',role:'teacher'}),null);
 assert.equal(authorizedRole({active:true,role:'owner'}),null);
 assert.equal(authorizedRole({active:true,role:'student'}),null);
 assert.equal(authorizedRole(undefined),null);
});

test('normalizeEmail and normalizeDomain reject malformed, whitespace, and multi-@ inputs',()=>{
 assert.equal(normalizeEmail('  Teacher.One@School.AC.TH  '),'teacher.one@school.ac.th');
 assert.equal(normalizeEmail('not-an-email'),null);
 assert.equal(normalizeEmail('a@b@school.ac.th'),null);
 assert.equal(normalizeEmail('a..b@school.ac.th'),null);
 assert.equal(normalizeEmail('.a@school.ac.th'),null);
 assert.equal(normalizeEmail('a@localhost'),null);
 assert.equal(normalizeEmail('a@school.ac.th '), 'a@school.ac.th');
 assert.equal(normalizeEmail('a b@school.ac.th'),null);

 assert.equal(normalizeDomain('@School.AC.TH'),'school.ac.th');
 assert.equal(normalizeDomain('*.school.ac.th'),null);
 assert.equal(normalizeDomain('school..ac.th'),null);
 assert.equal(normalizeDomain(''),null);
});

test('parseTeacherAllowlist stays unenforced by default and enforces exact allowlist when valid',()=>{
 const empty=parseTeacherAllowlist({});
 assert.equal(empty.enforced,false);
 assert.equal(empty.configInvalid,false);
 assert.equal(isAllowedTeacherEmail('any@example.org',empty).allowed,true);

 const configured=parseTeacherAllowlist({
  NEXT_PUBLIC_TEACHER_ALLOWED_DOMAINS:'school.ac.th',
  NEXT_PUBLIC_TEACHER_ALLOWED_EMAILS:'guest.teacher@gmail.com',
 });
 assert.equal(configured.enforced,true);
 assert.equal(configured.configInvalid,false);
 assert.deepEqual(configured.domains,['school.ac.th']);
 assert.deepEqual(configured.emails,['guest.teacher@gmail.com']);
 assert.deepEqual(configured.invalidEntries,[]);

 // Positive cases
 assert.equal(isAllowedTeacherEmail('kru.a@school.ac.th',configured).reason,'domain-allowlisted');
 assert.equal(isAllowedTeacherEmail('GUEST.TEACHER@GMAIL.COM',configured).reason,'email-allowlisted');

 // Negative cases: suffix spoofing, subdomain spoofing, unrelated domain
 assert.equal(isAllowedTeacherEmail('attacker@evil-school.ac.th',configured).allowed,false);
 assert.equal(isAllowedTeacherEmail('attacker@school.ac.th.evil.com',configured).allowed,false);
 assert.equal(isAllowedTeacherEmail('attacker@sub.school.ac.th',configured).allowed,false);
 assert.equal(isAllowedTeacherEmail('random@gmail.com',configured).allowed,false);
});

test('181-B: invalid-only OR mixed valid+invalid allowlist config fails closed globally',()=>{
 const broken=parseTeacherAllowlist({NEXT_PUBLIC_TEACHER_ALLOWED_DOMAINS:'*.invalid'});
 assert.equal(broken.enforced,true);
 assert.equal(broken.configInvalid,true);
 assert.equal(isAllowedTeacherEmail('anyone@school.ac.th',broken).reason,'allowlist-config-invalid');

 const mixed=parseTeacherAllowlist({
  NEXT_PUBLIC_TEACHER_ALLOWED_DOMAINS:'spw.ac.th, invalid_domain',
  NEXT_PUBLIC_TEACHER_ALLOWED_EMAILS:'guest.teacher@gmail.com',
 });
 assert.equal(mixed.enforced,true);
 assert.equal(mixed.configInvalid,true);
 assert.deepEqual(mixed.invalidEntries,['invalid_domain']);
 // Even valid domain & explicit email MUST be rejected when any entry in config is malformed
 assert.equal(isAllowedTeacherEmail('kru@spw.ac.th',mixed).allowed,false);
 assert.equal(isAllowedTeacherEmail('kru@spw.ac.th',mixed).reason,'allowlist-config-invalid');
 assert.equal(isAllowedTeacherEmail('guest.teacher@gmail.com',mixed).allowed,false);
 assert.equal(isAllowedTeacherEmail('guest.teacher@gmail.com',mixed).reason,'allowlist-config-invalid');

 // super_admin break-glass still works in evaluateWorkspaceAccess even if allowlist config is malformed
 const ownerRecovery=evaluateWorkspaceAccess({
  uid:'owner1',
  email:'owner@gmail.com',
  fromCache:false,
  profile:{active:true,role:'super_admin'},
  allowlist:mixed,
 });
 assert.equal(ownerRecovery.authorized,true);
 assert.equal(ownerRecovery.role,'super_admin');
});

test('evaluateTeacherRegistration requires allowlist, verified email, no existing profile, and owner approval',()=>{
 const allowlist=parseTeacherAllowlist({NEXT_PUBLIC_TEACHER_ALLOWED_DOMAINS:'school.ac.th'});

 const ok=evaluateTeacherRegistration({
  email:'kru@school.ac.th',
  emailVerified:true,
  hasExistingProfile:false,
  allowlist,
 });
 assert.equal(ok.allowed,true);
 assert.equal(ok.requiresOwnerApproval,true);

 assert.equal(evaluateTeacherRegistration({
  email:'kru@school.ac.th',
  emailVerified:false,
  hasExistingProfile:false,
  allowlist,
 }).reason,'email-not-verified');

 assert.equal(evaluateTeacherRegistration({
  email:'kru@school.ac.th',
  emailVerified:true,
  hasExistingProfile:true,
  allowlist,
 }).reason,'profile-already-exists');

 assert.equal(evaluateTeacherRegistration({
  email:'outsider@other.org',
  emailVerified:true,
  hasExistingProfile:false,
  allowlist,
 }).reason,'domain-not-allowed');
});

test('roleCapabilities enforces strict least-privilege separation',()=>{
 const teacher=roleCapabilities('teacher');
 assert.equal(teacher.canGradeAssignedCourses,true);
 assert.equal(teacher.canReadGlobalStudents,false);
 assert.equal(teacher.canManageMasterRecords,false);
 assert.equal(teacher.canManageAllCourses,false);
 assert.equal(teacher.canApproveTeachers,false);
 assert.equal(teacher.canAccessBackup,false);

 const admin=roleCapabilities('admin');
 assert.equal(admin.canReadGlobalStudents,true);
 assert.equal(admin.canApproveTeachers,false);
 assert.equal(admin.canAccessBackup,false);

 const owner=roleCapabilities('super_admin');
 assert.equal(owner.canApproveTeachers,true);
 assert.equal(owner.canAccessBackup,true);

 const none=roleCapabilities(null);
 assert.equal(Object.values(none).every(v=>v===false),true);
});

test('evaluateWorkspaceAccess fails closed on cache, inactive profile, or non-allowlisted teacher while preserving super_admin recovery',()=>{
 const allowlist=parseTeacherAllowlist({NEXT_PUBLIC_TEACHER_ALLOWED_DOMAINS:'school.ac.th'});

 // Cached Firestore snapshot MUST NEVER authorize
 assert.equal(evaluateWorkspaceAccess({
  uid:'u1',
  email:'kru@school.ac.th',
  fromCache:true,
  profile:{active:true,role:'teacher'},
  allowlist,
 }).reason,'cached-profile-untrusted');

 // Active allowlisted teacher succeeds with least-privilege capabilities
 const teacherOk=evaluateWorkspaceAccess({
  uid:'u1',
  email:'kru@school.ac.th',
  fromCache:false,
  profile:{active:true,role:'teacher'},
  allowlist,
 });
 assert.equal(teacherOk.authorized,true);
 assert.equal(teacherOk.role,'teacher');
 assert.equal(teacherOk.capabilities.canReadGlobalStudents,false);

 // Non-allowlisted teacher blocked when allowlist is enforced
 assert.equal(evaluateWorkspaceAccess({
  uid:'u2',
  email:'external@gmail.com',
  fromCache:false,
  profile:{active:true,role:'teacher'},
  allowlist,
 }).authorized,false);

 // super_admin retains break-glass recovery access even if allowlist is misconfigured
 const ownerRecovery=evaluateWorkspaceAccess({
  uid:'owner1',
  email:'owner@gmail.com',
  fromCache:false,
  profile:{active:true,role:'super_admin'},
  allowlist,
 });
 assert.equal(ownerRecovery.authorized,true);
 assert.equal(ownerRecovery.role,'super_admin');
});
