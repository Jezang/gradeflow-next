# Sakura Evolution integrated candidate — draft, not a release
Base integration: feat/sakura-evolution-integration at 56b2c7fa2f2a28a0b423888a4eb662c123d1866a.
Stack: #94, #96–109; includes the equivalent #95 mobile label fix in #101.
Candidate adds compact six-section Sakura Studio and optional all-sections view; student selection, balance and in-memory state remain shared.
## Acceptance gates
- Confirm candidate CI at exact SHA: prototype/build, rules and wallet recovery, Auth Emulator, academic persistence, mobile Chromium/WebKit, other existing checks.
- Do not infer a green result for a workflow that did not run.
- Preview only with explicit demo flag, Firebase preview environment and academic write pilot flags off. Hosted non-preview merit route rejected.
- Verify mobile widths, QR duplicate/expiry, reservation, free outfits, event dates, profile export, reduced motion, navigation and reload reset using synthetic data.
- Verify real staging project identity and read-only permission gates before any hosted test. No real student information, score mutations, SGS, or production deployment.
## Unresolved
- UI remains in-memory; emulator scripts are test-only, not callable from application routes.
- No production-grade QR issuance or clock, real school Google account acceptance, persistent profile/event gifts, or authenticated backup provenance.
- Wallet rehearsal has a single synthetic course/session; multi-course and term scoping require separate design.
- Do not merge stacked PRs individually into main. This candidate targets the existing integration branch for review only; require explicit review and latest base comparison before integration merge.
