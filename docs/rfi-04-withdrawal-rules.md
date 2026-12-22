# RFI-04 — Withdrawal Global Student Active Security Hardening (`RELEASE_HOLD` / `SYNTHETIC_ONLY`)

- **Base SHA:** `f2e7c5efc41fe3132f13f5baa4c1a0228c452d45` (`main`)
- **Branch:** `security/v1-withdrawal-global-student-rules`
- **Status:** Draft Security Hardening PR (separate from PR #177; DO NOT publish Rules without Owner approval)

## Change Summary
- Added a dedicated student-only helper `activeGlobalStudent(sid)` in `firestore.rules`:
  ```
  function activeGlobalStudent(sid){return sid is string && sid.size() > 0 && getAfter(/databases/$(database)/documents/students/$(sid)).data.active == true;}
  ```
- Enforced `activeGlobalStudent(sid)` inside `validResult()` on live `teachingAssignments/{cid}/work/{wid}/submissions/{sid}` creates and updates.
- Preserved all existing invariants:
  - `activeRecord(kind, id)` untouched.
  - `students` collection read permissions remain `admin()` only (regular `teacher` still cannot read `students` directly).
  - Historical scores & `history` remain readable after student deactivation.
  - Owner staged legacy import (`importPending == true`), `legacyArchives`, `attendance`, and `history` rules untouched.
- Added Direct SDK Firestore Rules emulator tests (`tests/v1-withdrawal-global-student-rules.test.mjs`) covering:
  - 5×3 withdrawal matrix (`Active/Active`, `Active/Inactive`, `Inactive/Active`, `Inactive/Inactive`, `Missing/Active`) for both create and update+history across `teacher`, `admin`, and `super_admin`.
  - Atomic batch deactivation + score write denied via `getAfter()`.
  - Reactivation flow + historical score readability.
  - Empirical Rules access budget check confirming **Create ≤ 6** and **Update+History ≤ 2** succeed atomically for both `teacher` and `owner`.

## Coordination Note for PR #177
When combining this Security Patch with PR #177 (`feat/v1-rules-first-import`), lower PR #177's default chunk sizes to `Create <= 6 / Update <= 2` and re-run the combined emulator suite before considering release.
