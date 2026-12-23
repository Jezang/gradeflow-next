# GradeFlow V1.1 — Integrated Rules-first Import Candidate (`RELEASE_HOLD` / `SYNTHETIC_ONLY`)

- **Base SHA:** `f2e7c5efc41fe3132f13f5baa4c1a0228c452d45` (`main`)
- **Branch:** `feat/v1.1-rules-first-integrated` (combines Draft PR #177 + Draft PR #178)
- **Status:** Integrated Draft Candidate (`RELEASE_HOLD` / `NO-GO` until Real-device synthetic QA, Protected Hosted QA, Backup capacity review, and explicit Owner approval)

## Integrated Changes
1. **RFI-05 Closed at Workspace Level (`app/workspace/page.tsx` + `app/workspace/scanner.tsx`):**
   - Workspace navigation guard (`importGuard`) locks sidebar nav, mobile bottom nav, role mode switch, sign-out, and `/login` links whenever an import operation or recovery/portal queue is active so `Scanner` cannot be unmounted mid-recovery.
2. **RFI-04 Integrated Withdrawal Rules (`firestore.rules`):**
   - `activeGlobalStudent(sid)` via `getAfter(/databases/$(database)/documents/students/$(sid)).data.active == true` enforced inside `validResult()` across `teacher`, `admin`, and `super_admin` without granting teachers read access to `students`.
3. **Chunk Sizes Calibrated for Combined Rules (`lib/v1-rules-first-import.ts`):**
   - `DEFAULT_CREATE_CHUNK_SIZE = 6` (`MAX = 6`), `DEFAULT_UPDATE_CHUNK_SIZE = 2` (`MAX = 2`).
   - Verified end-to-end under the combined `firestore.rules` (40 creates in 7 chunks of 6, 40 updates in 20 chunks of 2, and regular `teacher` blocked directly by Rules on `global inactive + roster active`).
4. **Combined Emulator Suite (`package.json` `test:rules`):**
   - Runs all 4 suites together: `tests/firestore.test.mjs`, `tests/student-enrollment-emulator.test.mjs`, `tests/v1-rules-first-import-emulator.test.mjs`, and `tests/v1-withdrawal-global-student-rules.test.mjs`.

## Remaining Gates Before Any Production Enablement
1. Complete Local Import offline QA (`10 Offline`, Mac Chrome, real iPhone) and full UI Recovery QA on a dedicated Firebase Test Project.
2. Separate V1 Backup capacity maintenance (`MAX_ROWS = 5000`).
3. Measure actual hosted Reads/Writes with Student Portal enabled.
4. Explicit Owner approval for Controlled Synthetic Test and Production release.
