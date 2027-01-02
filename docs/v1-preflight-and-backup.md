# GradeFlow V1 — G5.1 Production Data Preflight & Backup Capacity Upgrade (`RELEASE_HOLD`)

## Purpose
1. **G5.1 Production Data Preflight (Read-Only):**
   - Before deploying `RFI-04` Firestore Rules (`activeGlobalStudent(sid)` in `validResult()`), `super_admin` must verify that every active roster student in every active course has a matching global `students/{sid}` document with `active == true`.
   - Even with `NEXT_PUBLIC_V1_RULES_FIRST_IMPORT_ENABLED=false`, `validResult()` governs legacy manual score writes as well. Running G5.1 Preflight first prevents accidental live grading rejections.
   - Strictly read-only (`getDocsFromServer` only, fail-closed on `fromCache` or `hasPendingWrites`).
- Exported JSON (`gradeflow-g5-preflight-v1`) contains **aggregate counts and summaries only** (no `studentId`, no `courseId`, no individual detail strings). Per-record blocker diagnostics stay strictly in-memory on the authenticated `super_admin` screen.
- Clearly separates **Core Documents** (Preflight estimate excluding `teacherRequests`, `history`, `legacyArchives`), **Backup Documents** (actual count read during Backup export), **Backup Size** (actual JSON MB), and **Capacity Status** (`OK` / `APPROACHING_LIMIT` / `OVER_LIMIT`).

2. **V1 Backup Capacity Upgrade (300+ Students Ready):**
   - Replaces single-query `limit(501)` cliff and legacy `5,000`-row / `10 MB` cap with cursor-paginated server reads (`orderBy(documentId())` + `startAfter`, `PAGE_SIZE = 500`, `MAX_COLLECTION_ROWS = 5,000`).
   - Raises full backup cap to **`25,000` documents / `25 MB`** while preserving 100% backward compatibility with `gradeflow-firestore-v1` and `npm run rehearse:recovery`.
   - Adds optional **Term-scoped Backup (`scope: { mode: 'term', termId }`)** with matching scope-aware live comparison (`compare()`), preventing false-positive `extra` diffs across terms and keeping large multi-term schools well within browser limits.

## Safety & Scope
- Zero changes to `firestore.rules`, Auth, IAM, or server APIs.
- Zero merge conflicts with PR #179 (`feat/v1.1-rules-first-integrated`).
- `Backup Center` remains gated strictly to `role === 'super_admin'`.
- Note on Preflight document count: G5.1 Preflight reads master records, courses, rosters, works, and submissions (intentionally skipping `history` and `legacyArchives` subcollections to save read quota). Full Backup includes `history` and `legacyArchives`.
