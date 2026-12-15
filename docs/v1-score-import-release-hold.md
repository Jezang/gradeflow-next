# V1.1 import — initial integration (RELEASE_HOLD)

Owner authorized isolated branch and draft PR synthetic QA only. Base f2e7c5efc41fe3132f13f5baa4c1a0228c452d45. No merge, deployment, billing, production writes, Rules publication or V2 changes.

This commit integrates only the Phase 7 CSV validation/preview into V1 Scanner. No write button, no new API, no Firestore rules changes. It is not a complete release candidate. The prior 104/104 were standalone prototype results, not evidence for this commit. Outstanding: browser XLSX security integration; actual atomic transaction with authorization, durable receipt, concurrency and linked audit; emulator access-call limits; post-commit sync retry and published student visibility; existing SGS HTML clipboard and device QA. No proposed 50 or 249 cap is approved for writes. Preserve existing manual scoring. Run existing CI and inspect exact SHA results. No release before independent acceptance and owner approval.

## XLSX preview increment
Browser-only restricted XLSX parser adapted from inspected Phase 7 checkpoint. First worksheet only, no formula evaluation, numeric IDs rejected by mapping validation, no fallback. Added ZIP-invalid/oversize and typed mapping tests; actual browser integration/security fixture tests on this exact commit remain outstanding. This is still preview-only. No changes to Firestore, authorization or sync routes.

## Atomic transaction emulator candidate
Added a demo-gradeflow-only Firestore Web SDK candidate, not wired to the UI or API. It uses V1 submissions and existing paired history Rules, checks scope/roster and expected update time, performs all reads before writes, and rejects stale retries. Existing Rules are unmodified. The 50-row probe ceiling is not an approved production cap. Added actual emulator probes for 1/2/3/4/5/8/12/20/40/50 creates and edits, with atomic rollback verification and diagnostic logs. Need exact SHA CI, inspect the probe results, mixed/admin cases, durable receipt / unknown outcome handling, and a practical whole-class architecture before any production write path. The probe uses only synthetic fixtures and does not access a real Firebase project.
