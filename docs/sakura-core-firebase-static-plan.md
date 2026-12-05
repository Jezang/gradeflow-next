# Sakura Core Firebase Static Edition — feasibility gate
Status: RELEASE_HOLD. Experimental branch from `216a40c82388fbfa9d54cd680c80fd83a77c4c57` (#165). #164 `32e02ce`, #165 and main stay unchanged. No Billing, cloud deployment, production IAM/rules/data changes, new paid service or feature expansion.

## Goal
Keep Sakura UI, Firebase Auth and Firestore, QR/teacher gradebook and ZipGrade. Target Firebase Hosting Spark static assets; remove reliance on hosted Admin SDK/Runtime/private keys. This is an architectural change, not a deployment-ready build.

## Existing blockers
- 18 app/api route handlers and one dynamic app/portal/[kind] page in source. Inventory client callers, required behavior, and classify each as static/client+Rules replacement, deferred, or removed from static target only. Do not expose service secrets to the browser. Disable server-only LINE integration unless a safe alternative is separately approved.
- next.config.mjs currently derives mode from Vercel; static export requires explicit Staging-only mode, static routes and a successful export without dynamic API handlers. Add isolated Hosting configuration with no live deployment step.
- Existing Firestore Rules deny all direct studentPortalViews, bindings, owners and config access; do not loosen these legacy paths. School Google service currently verifies token revocation/current account, unique active roster and reciprocal ownership before published results read. Browser-only Auth/Rules cannot exactly reproduce live Admin user checks. Document residual token lifetime/revocation and require prompt binding disable/reassignment controls.
- ZipGrade write flag is currently limited to Staging/emulator; production enablement needs separate acceptance, not a side effect of migration.

## Proposed static-only data boundary (design, not implemented)
Use a new isolated published-results namespace. Teacher/admin approves a binding for a verified Google UID + exact canonical five-digit school email and active unique roster; no student-controlled assignment of identity. A restricted onboarding request may contain only the authenticated UID/email and minimal status, with admin verification and no roster discovery. Enforce reciprocal ownership, active binding, provider/email verification, exact school email, server request.time window and enabled publication on every relevant read; no anonymous, cross-user, raw roster/grades, broad queries or student writes. Use minimal projected score fields only. Avoid offline persistent caching for student results; clear UI on close/sign-out and acknowledge previously downloaded data cannot be recalled. Rules must validate all writer permissions, field schemas, limits and source integrity; use trusted teacher publication with explicit bounded batches, conflict handling and audit. Do not claim equivalence with current Admin-mediated checks until tested and accepted. Public contact stays off or only approved institutional channels, never personal records.

## Milestones
1. Audit callers and produce isolated static export spike with synthetic-only settings; leave protected student paths disabled.
2. Design and implement minimal static teacher/student publication and UID-binding flows in emulator, with migration/rollback design and no real data.
3. Test anonymous/unverified/wrong-domain/wrong-provider/cross-UID/duplicate or reassigned binding/disabled window/clock manipulation/unauthorized write/broad query and field leakage, plus teacher ownership, audit, stale projection, ZipGrade midterm/final and partial failure. Include normal read/write acceptance with synthetic users.
4. Verify complete static build, no Admin SDK/private credentials in shipped output, QR camera/browser support, mobile UX, quota estimation and no regressions. Track feature parity and known differences; no assumed full parity.
5. Only after review and explicit owner approval, plan a protected Staging Hosting test with synthetic data; static assets are public unless separately protected, so do not treat Hosting URL as an authentication boundary. Check Spark quotas and school account policies. Never publish production rules or migrate real scores before separate approval.

No implementation, test execution or cloud change asserted by this planning commit.
