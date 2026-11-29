# GradeFlow Next 1.0 — Sakura Official Edition

Approved revised roadmap: Phases 1, 2, 4, 5, 6, 7. Phase 3 is deferred pending user feedback; it is not part of Version 1.0. Keep original phase numbers for traceability. Develop on an isolated branch from the verified production commit aa97f43dad1cb4fb4543dd29cd4d4013ba49971c (PR #68). Existing release/v1.0-rc1 is historical and is not overwritten. Production remains unchanged until release acceptance.

## Phase 1 — Performance Engine (in progress)
- Baseline cold/warm authenticated initial lookup and rank-only requests with synthetic staging data. Record median/p95 end-to-end, server authentication/source timing and Firestore reads for a realistic class; never record student IDs, tokens or scores in telemetry.
- Goal: 1–2 seconds for typical initial score display, not a guaranteed SLA. Measure on Mac and mobile; keep current no-store and fail-closed authorization.
- Batch and deduplicate document reads only inside one read-only transaction; keep bounded query sizes and verify equal results. Assess function region against actual database location before changing it.
- Evaluate precomputed summaries and rank invalidation using existing teacher writes; do not introduce stale grades, billable triggers, shared personal caches or partial rankings. Measure read/write quotas before adoption.
- Provide loading skeletons and independent rank loading; explicit timeout/error/retry feedback.

## Phase 2 — Student Portal 2.0
- Preserve Sakura styling, existing student number including leading zeros, semester switch, work filters, grade zero vs missing, attendance and ranking.
- Add per-subject summaries, due dates, overdue/soon indicators, recent graded work; respect actual deadlines and term membership.
- Mobile accessibility, keyboard navigation, responsive layout. No invented due dates or scores.

## Phase 3 — School Google sign-in (deferred, excluded from 1.0)
- Owner requested postponement until feedback from actual users. No implementation, activation, domain/email collection or student account provisioning in this release.
- Maintain the current authenticated administrator-only score lookup. No anonymous access to personal grades by student number alone. Existing synthetic preview can be used for feedback; real records remain protected.
- Revisit school sign-in separately after explicit approval.

## Phase 4 — Sakura Champions 2.0
- Reuse teacher Hall of Fame submission-ratio formula, tie handling, active scope and SVG avatars; own rank and podium without exposing peer identities.
- Weekly achievements, streaks and growth from real available event history; document calculation rules and show unavailable if data insufficient.
- Ranking refresh independent from initial scores; consider precomputed aggregates only with invalidation, privacy and quota tests.

## Phase 5 — Teacher Dashboard 2.0
- Missing-work and ungraded-work summaries, fast scoped search, existing student link copy, reliable auto-save/QR workflow.
- Score change audit history with author/time and least-privilege access, no destructive migrations; regression test existing scanner and gradebook workflows.

## Phase 6 — Security & Backup
- Role/term/scope checks, revoked sessions, unauthorized lookup and duplicate student-number denial; no secrets or personal data in logs.
- Check rules and budget/read-write estimates. Preserve encrypted backups; verify restore with synthetic staging and document recovery limitations. Production data access and secret management remain restricted.

## Phase 7 — Acceptance & release
- All eight GitHub workflows green on exact release commit, staging preview READY, authenticated end-to-end tests for admin/teacher, synthetic student-interface usability tests, mobile and desktop, measured performance and quota results.
- Release only after successful authorization and security tests and backup/rollback plan; review production target, feature flags and exact SHA. Version label 1.0.0 only after acceptance.
- Keep Firebase Spark as target; no paid upgrade or production rules/auth/data changes without separate explicit approval. Rollback to known-good production deployment if regression occurs.

## Current status
- Phases 1–2 include batched reads, Server-Timing, subject summaries, deadlines, and loading feedback. [Performance evidence and hosted acceptance](sakura-performance-staging.md).
- Phase 4 adds dated own activity and grades where source history supports them, plus a synthetic podium. [Calculation rules](sakura-champions-calculations.md).
- Phase 5 adds course-scoped missing and ungraded work totals, search, and a server-backed audit history viewer.
- Phase 6 adds encrypted backup archives and a synthetic emulator recovery workflow. [Scope and recovery limits](backup-restore-v2.md).
- Phase 7 still requires hosted admin and teacher acceptance, physical mobile and QR checks, hosted latency and quota measurements, and release approval.

Owner scope revision: defer Phase 3; no Google student login or public real-score lookup in v1.0. Collect feedback before reconsidering.

## Scanner acceptance update
- Owner reported the previous staging preview's camera scan worked and requested automatic save for both receive-only and grade modes. This change defaults camera auto-save on, retains an optional manual confirmation mode, keeps the camera running for successive students, and reuses the existing transactional duplicate protection and score validation. USB scanners that emit Enter retain existing behavior.
- On the new preview, use synthetic data only: scan an unsubmitted student in receive-only mode and verify a null score; scan an unsubmitted student in immediate grade mode at a chosen score (including zero); scan the same QR twice and verify the original submission/score is unchanged; scan the next student without reopening the camera; verify disabling auto-save requires confirmation. Check permission rejection, refresh, and the actual score on the student page. This new behavior must be retested on a physical mobile device before release.
