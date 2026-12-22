# GradeFlow V1.1 — Rules-first Chunked Import (`RELEASE_HOLD` / `SYNTHETIC_ONLY`)

- **Base SHA:** `f2e7c5efc41fe3132f13f5baa4c1a0228c452d45` (`main`)
- **Branch:** `feat/v1-rules-first-import`
- **Status:** Local branch candidate (`RELEASE_HOLD` / `NO-GO` until Emulator CI + Real-device synthetic QA + Owner approval)

## Summary of Changes
- Reused verified browser CSV/XLSX preview modules (`lib/v1-score-import-preview.ts`, `lib/v1-score-xlsx-browser.mjs`, `lib/v1-score-xlsx-browser.d.mts`).
- Added `lib/v1-rules-first-import.ts`: sequential client-side chunked import engine using standard Firebase Web SDK under unmodified `firestore.rules` (no Admin SDK, no OIDC/WIF, no new server API route).
  - Conservative defaults: `createChunkSize = 8` (max `10`), `updateChunkSize = 3` (max `4`); skips unchanged scores.
  - Stops immediately on partial failure; exposes `reconcileRulesFirstImport()` using fresh server reads.
  - Marks ambiguous creates after lost response as `review-required` (`REVIEW_REQUIRED`) because V1 Rules do not allow `auditId` on initial create; never auto-overwrites.
  - Proves updates after lost response via deterministic `history/import_<operationId>`.
  - Admin/owner runs enable `checkGlobalStudentActive` to block `students/{sid}.active === false` even when `roster/{sid}.active` is still `true` (high-priority withdrawal gap noted in independent review; regular teacher role still depends on `firestore.rules` unmodified boundary / timely owner withdrawal).
  - Separates Gradebook write status from Student Portal sync status (`disabled` / `pending` / `synced` / `failed`), never treating a disabled portal flag's `true` return as synced, and exposes quota estimator flagging Student Portal `limit(449)` worst-case read pressure.
- Added default-off gated UI (`app/workspace/rules-first-score-import.tsx`, enabled only when `NEXT_PUBLIC_V1_RULES_FIRST_IMPORT_ENABLED === 'true'`) wired into `app/workspace/scanner.tsx` with zero browser storage persistence.
- Added unit suite (`tests/v1-rules-first-import.test.mjs`) and Firestore Rules Emulator suite (`tests/v1-rules-first-import-emulator.test.mjs`).

## Open Gates Before Any Production Enablement
1. Run `npm run test:rules` (including `tests/v1-rules-first-import-emulator.test.mjs`) against real Firestore Rules Emulator (requires Java 21 / GitHub Actions CI `firestore` job).
2. Resolve policy for regular-teacher role on `students/{sid}.active === false` while `roster/{sid}.active === true`.
3. Measure actual Reads/Writes with Student Portal enabled.
4. Complete real-device synthetic QA (Mac Safari, Mac Chrome, real iPhone) and separate V1 Backup capacity maintenance (`MAX_ROWS = 5000`).
5. Explicit owner approval before merging, pushing, or enabling `NEXT_PUBLIC_V1_RULES_FIRST_IMPORT_ENABLED`.
