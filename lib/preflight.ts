import {LEGACY_MAX_ROWS,MAX_COLLECTION_ROWS,MAX_ROWS} from './backup.ts';

export type PreflightStudent={id:string;active:boolean};
export type PreflightMasterRecord={id:string;active:boolean};
export type PreflightProfile={id:string;active:boolean;role:string};
export type PreflightCourse={
 id:string;
 active:boolean;
 teacherUid:string;
 roomId:string;
 subjectId:string;
 termId:string;
};
export type PreflightRosterEntry={
 courseId:string;
 studentId:string;
 fieldStudentId:unknown;
 active:boolean;
};

export type PreflightBlockerCode=
 |'MISSING_GLOBAL_STUDENT'
 |'INACTIVE_GLOBAL_STUDENT'
 |'ROSTER_STUDENT_ID_MISMATCH'
 |'MISSING_OR_INACTIVE_COURSE_TEACHER'
 |'MISSING_COURSE_MASTER_REF';

export type PreflightWarningCode=
 |'INACTIVE_COURSE_WITH_ACTIVE_ROSTER_ISSUE'
 |'LEGACY_BACKUP_LIMIT_EXCEEDED'
 |'APPROACHING_BACKUP_LIMIT'
 |'OVER_BACKUP_LIMIT';

export type CapacityStatus='OK'|'APPROACHING_LIMIT'|'OVER_LIMIT'|'UNKNOWN';

export type PreflightBlocker={
 code:PreflightBlockerCode;
 courseId:string;
 roomId:string;
 subjectId:string;
 termId:string;
 studentId?:string;
 detail:string;
};

export type PreflightWarning={
 code:PreflightWarningCode;
 courseId?:string;
 studentId?:string;
 detail:string;
};

export type PreflightInput={
 students:PreflightStudent[];
 rooms:PreflightMasterRecord[];
 subjects:PreflightMasterRecord[];
 terms:PreflightMasterRecord[];
 profiles:PreflightProfile[];
 courses:PreflightCourse[];
 rosters:PreflightRosterEntry[];
 coreDocuments?:number;
 maxCollectionCount?:number;
 largestCollectionPath?:string;
};

export type PreflightCounts={
 students:number;
 activeStudents:number;
 inactiveStudents:number;
 courses:number;
 activeCourses:number;
 activeRosterEntriesInActiveCourses:number;
 missingGlobalStudents:number;
 inactiveGlobalStudents:number;
 rosterStudentIdMismatches:number;
 courseTeacherIssues:number;
 courseMasterRefIssues:number;
 coreDocuments:number|null;
 maxCollectionCount:number|null;
 legacyBackupLimitPct:number|null;
 backupLimitPct:number|null;
 capacityStatus:CapacityStatus;
};

export type PreflightReport={
 verdict:'GO_FOR_RULES'|'BLOCKED_FIX_DATA_FIRST';
 counts:PreflightCounts;
 blockers:PreflightBlocker[];
 warnings:PreflightWarning[];
};

// Strictly aggregate PII-free export: omits studentId, courseId, and individual detail lines.
export type SanitizedPreflightExport={
 format:'gradeflow-g5-preflight-v1';
 checkedAt:string;
 project:string;
 verdict:PreflightReport['verdict'];
 scopeNote:'core-documents-only-excludes-teacherRequests-history-legacyArchives';
 counts:PreflightCounts;
 totalBlockers:number;
 totalWarnings:number;
 blockerSummary:Record<string,number>;
 warningSummary:Record<string,number>;
};

export function evaluateBackupCapacityStatus(input:{
 documentCount:number|null;
 maxCollectionCount?:number|null;
 sizeBytes?:number|null;
 maxBytes?:number;
}):CapacityStatus{
 if(input.documentCount===null&&input.maxCollectionCount==null&&input.sizeBytes==null){
  return 'UNKNOWN';
 }
 const overDocs=input.documentCount!==null&&input.documentCount>MAX_ROWS;
 const overCol=typeof input.maxCollectionCount==='number'&&input.maxCollectionCount>MAX_COLLECTION_ROWS;
 const overBytes=typeof input.sizeBytes==='number'&&typeof input.maxBytes==='number'&&input.sizeBytes>input.maxBytes;
 if(overDocs||overCol||overBytes)return 'OVER_LIMIT';

 const nearDocs=input.documentCount!==null&&input.documentCount>=Math.floor(MAX_ROWS*0.8);
 const nearCol=typeof input.maxCollectionCount==='number'&&input.maxCollectionCount>=Math.floor(MAX_COLLECTION_ROWS*0.8);
 const nearBytes=typeof input.sizeBytes==='number'&&typeof input.maxBytes==='number'&&input.sizeBytes>=Math.floor(input.maxBytes*0.8);
 if(nearDocs||nearCol||nearBytes)return 'APPROACHING_LIMIT';

 return 'OK';
}

export function evaluateProductionPreflight(input:PreflightInput):PreflightReport{
 const studentMap=new Map(input.students.map(s=>[s.id,s]));
 const roomMap=new Map(input.rooms.map(r=>[r.id,r]));
 const subjectMap=new Map(input.subjects.map(s=>[s.id,s]));
 const termMap=new Map(input.terms.map(t=>[t.id,t]));
 const profileMap=new Map(input.profiles.map(p=>[p.id,p]));
 const courseMap=new Map(input.courses.map(c=>[c.id,c]));

 const blockers:PreflightBlocker[]=[];
 const warnings:PreflightWarning[]=[];

 let activeCourses=0;
 let activeRosterEntriesInActiveCourses=0;
 let missingGlobalStudents=0;
 let inactiveGlobalStudents=0;
 let rosterStudentIdMismatches=0;
 let courseTeacherIssues=0;
 let courseMasterRefIssues=0;

 for(const course of input.courses){
  if(!course.active)continue;
  activeCourses++;
  const teacher=profileMap.get(course.teacherUid);
  if(!teacher||teacher.active!==true){
   courseTeacherIssues++;
   blockers.push({
    code:'MISSING_OR_INACTIVE_COURSE_TEACHER',
    courseId:course.id,
    roomId:course.roomId,
    subjectId:course.subjectId,
    termId:course.termId,
    detail:`teacherUid ${course.teacherUid||'(empty)'} missing or inactive in profiles`,
   });
  }
  const missingRefs:[string,boolean][]=[
   ['roomId',roomMap.has(course.roomId)],
   ['subjectId',subjectMap.has(course.subjectId)],
   ['termId',termMap.has(course.termId)],
  ];
  for(const [field,ok] of missingRefs){
   if(!ok){
    courseMasterRefIssues++;
    blockers.push({
     code:'MISSING_COURSE_MASTER_REF',
     courseId:course.id,
     roomId:course.roomId,
     subjectId:course.subjectId,
     termId:course.termId,
     detail:`${field} reference missing from master collection`,
    });
   }
  }
 }

 for(const entry of input.rosters){
  if(!entry.active)continue;
  const course=courseMap.get(entry.courseId);
  const globalStudent=studentMap.get(entry.studentId);
  const isLiveCourse=course?.active===true;

  if(isLiveCourse){
   activeRosterEntriesInActiveCourses++;
   if(entry.fieldStudentId!==undefined&&entry.fieldStudentId!==entry.studentId){
    rosterStudentIdMismatches++;
    blockers.push({
     code:'ROSTER_STUDENT_ID_MISMATCH',
     courseId:entry.courseId,
     roomId:course.roomId,
     subjectId:course.subjectId,
     termId:course.termId,
     studentId:entry.studentId,
     detail:`roster doc studentId field does not match document id ${entry.studentId}`,
    });
   }
   if(!globalStudent){
    missingGlobalStudents++;
    blockers.push({
     code:'MISSING_GLOBAL_STUDENT',
     courseId:entry.courseId,
     roomId:course.roomId,
     subjectId:course.subjectId,
     termId:course.termId,
     studentId:entry.studentId,
     detail:`students/${entry.studentId} does not exist (activeGlobalStudent rule will deny score writes)`,
    });
   }else if(globalStudent.active!==true){
    inactiveGlobalStudents++;
    blockers.push({
     code:'INACTIVE_GLOBAL_STUDENT',
     courseId:entry.courseId,
     roomId:course.roomId,
     subjectId:course.subjectId,
     termId:course.termId,
     studentId:entry.studentId,
     detail:`students/${entry.studentId}.active !== true while active in roster (withdraw from roster or reactivate student before deploying RFI-04 rules)`,
    });
   }
  }else if(!globalStudent||globalStudent.active!==true){
   warnings.push({
    code:'INACTIVE_COURSE_WITH_ACTIVE_ROSTER_ISSUE',
    courseId:entry.courseId,
    studentId:entry.studentId,
    detail:`inactive course still has active roster entry for missing/inactive students/${entry.studentId}`,
   });
  }
 }

 const coreDocuments=typeof input.coreDocuments==='number'&&Number.isFinite(input.coreDocuments)?input.coreDocuments:null;
 const maxCollectionCount=typeof input.maxCollectionCount==='number'&&Number.isFinite(input.maxCollectionCount)?input.maxCollectionCount:null;
 const capacityStatus=evaluateBackupCapacityStatus({documentCount:coreDocuments,maxCollectionCount});

 if(coreDocuments!==null){
  if(coreDocuments>MAX_ROWS){
   warnings.push({
    code:'OVER_BACKUP_LIMIT',
    detail:`core documents (${coreDocuments}) already exceed full backup limit (${MAX_ROWS}); use Term-scoped backup`,
   });
  }else if(coreDocuments>=Math.floor(MAX_ROWS*0.8)){
   warnings.push({
    code:'APPROACHING_BACKUP_LIMIT',
    detail:`core documents (${coreDocuments}) are at or above 80% of full backup limit (${MAX_ROWS})`,
   });
  }
  if(coreDocuments>LEGACY_MAX_ROWS){
   warnings.push({
    code:'LEGACY_BACKUP_LIMIT_EXCEEDED',
    detail:`core documents (${coreDocuments}) exceed legacy V1 backup cap (${LEGACY_MAX_ROWS}); upgraded paginated/scoped backup is required`,
   });
  }
 }

 if(maxCollectionCount!==null){
  const colLabel=input.largestCollectionPath?` (${input.largestCollectionPath})`:'';
  if(maxCollectionCount>MAX_COLLECTION_ROWS){
   warnings.push({
    code:'OVER_BACKUP_LIMIT',
    detail:`largest collection${colLabel} has ${maxCollectionCount} docs, exceeding per-collection limit (${MAX_COLLECTION_ROWS})`,
   });
  }else if(maxCollectionCount>=Math.floor(MAX_COLLECTION_ROWS*0.8)){
   warnings.push({
    code:'APPROACHING_BACKUP_LIMIT',
    detail:`largest collection${colLabel} has ${maxCollectionCount} docs (>= 80% of ${MAX_COLLECTION_ROWS} per-collection limit)`,
   });
  }
 }

 const activeStudents=input.students.filter(s=>s.active===true).length;
 return {
  verdict:blockers.length===0?'GO_FOR_RULES':'BLOCKED_FIX_DATA_FIRST',
  counts:{
   students:input.students.length,
   activeStudents,
   inactiveStudents:input.students.length-activeStudents,
   courses:input.courses.length,
   activeCourses,
   activeRosterEntriesInActiveCourses,
   missingGlobalStudents,
   inactiveGlobalStudents,
   rosterStudentIdMismatches,
   courseTeacherIssues,
   courseMasterRefIssues,
   coreDocuments,
   maxCollectionCount,
   legacyBackupLimitPct:coreDocuments!==null?Math.round((coreDocuments/LEGACY_MAX_ROWS)*100):null,
   backupLimitPct:coreDocuments!==null?Math.round((coreDocuments/MAX_ROWS)*100):null,
   capacityStatus,
  },
  blockers,
  warnings,
 };
}

export function sanitizePreflightReport(report:PreflightReport,meta:{project:string;checkedAt:string}):SanitizedPreflightExport{
 const blockerSummary:Record<string,number>={};
 for(const b of report.blockers)blockerSummary[b.code]=(blockerSummary[b.code]||0)+1;
 const warningSummary:Record<string,number>={};
 for(const w of report.warnings)warningSummary[w.code]=(warningSummary[w.code]||0)+1;
 return {
  format:'gradeflow-g5-preflight-v1',
  checkedAt:meta.checkedAt,
  project:meta.project,
  verdict:report.verdict,
  scopeNote:'core-documents-only-excludes-teacherRequests-history-legacyArchives',
  counts:{...report.counts},
  totalBlockers:report.blockers.length,
  totalWarnings:report.warnings.length,
  blockerSummary,
  warningSummary,
 };
}
