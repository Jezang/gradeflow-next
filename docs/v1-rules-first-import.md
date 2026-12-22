# GradeFlow V1.1 — Rules-first Chunked Import (`RELEASE_HOLD` / `SYNTHETIC_ONLY`)

- **Base SHA:** `f2e7c5efc41fe3132f13f5baa4c1a0228c452d45` (`main`)
- **Branch:** `feat/v1-rules-first-import`
- **Status:** Draft PR #177 (`RELEASE_HOLD` / `NO-GO` until Real-device QA, separate Withdrawal Rules hardening patch `RFI-04`, Quota measurement, and Owner approval)

## Summary of Changes
- Reused verified browser CSV/XLSX preview modules (`lib/v1-score-import-preview.ts`, `lib/v1-score-xlsx-browser.mjs`, `lib/v1-score-xlsx-browser.d.mts`).
- Added `lib/v1-rules-first-import.ts`: sequential client-side chunked import engine using standard Firebase Web SDK under unmodified `firestore.rules` (no Admin SDK, no OIDC/WIF, no new server API route).
  - Conservative defaults: `createChunkSize = 8` (max `10`), `updateChunkSize = 3` (max `4`); skips unchanged updates inside the engine itself (zero redundant history docs).
  - Stops immediately on partial failure; counts `clientReads` even on failed chunks; uses `+15` lookup overhead in worst-case Student Portal read estimation (`estimateImportQuota`).
  - `reconcileRulesFirstImport()` reads fresh server docs via `getDocFromServer()` with `!fromCache && !hasPendingWrites` (no cache fallback; read errors fail closed as `unknown`) in bounded concurrency batches.
  - Verifies all 5 history fields (`actor`, `beforeScore`, `beforeSubmitted`, `afterScore`, `afterSubmitted === true`) before proving an update committed; distinguishes `committedPreviously` vs `currentScoreMatches`; any mismatch fails closed to `review-required`.
  - Ambiguous creates after lost response stay `review-required` (`REVIEW_REQUIRED`) with explicit user acknowledgement (`reviewed-accepted`, zero Firestore write, zero fake history).
  - `mergeResumeResults()` reuses the exact `operationId` and preserves cumulative `committed`, `reviewed-accepted`, and `conflict` rows.
  - Per-student Student Portal sync state (`disabled` / `pending` / `acknowledged` / `failed`): newly reconciled commits automatically enter the Portal Sync queue; never treats a disabled portal flag's `true` return as acknowledged.
  - Admin/owner runs enable `checkGlobalStudentActive` to block `students/{sid}.active === false` while `roster/{sid}.active` is still `true`.
- Added default-off gated UI (`app/workspace/rules-first-score-import.tsx`, enabled only when `NEXT_PUBLIC_V1_RULES_FIRST_IMPORT_ENABLED === 'true'`) wired into `app/workspace/scanner.tsx` (key omits `maxScore` to avoid remounting active recovery state; adds `beforeunload` warning, file-parse sequence guard, per-row review table before confirm, and zero browser storage persistence).
- Added comprehensive unit suite (`tests/v1-rules-first-import.test.mjs`) and Firestore Rules Emulator suite (`tests/v1-rules-first-import-emulator.test.mjs`).

## Open Gates Before Any Production Enablement
1. **RFI-04 (Separate Draft Security Patch):** Enforce `activeRecord('students', sid)` in `firestore.rules` `validResult()` across all roles, regression-test V1 manual grading/QR scanner/attendance, and re-verify safe chunk sizes (`Create <= 6 / Update <= 2`).
2. **Real-device Synthetic QA:** Mac Safari, Mac Chrome, and real iPhone (including full UI recovery & offline Local Import fallback).
3. **Quota & Backup Maintenance:** Measure actual Reads/Writes with Student Portal enabled; address V1 Backup capacity (`MAX_ROWS = 5000`) separately.
4. **Release Isolation & Approval:** Protected hosted synthetic Firebase project before any controlled production synthetic test; explicit owner approval required.
