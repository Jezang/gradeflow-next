# GradeFlow Next 2.0 — Protected Preview acceptance worksheet

**Candidate only, not a release.** PR #128, SHA `ba3a880848b2d2a787bc5ae63d6e54429c3e7741`.
This worksheet is on a separate documentation branch so the candidate SHA and its CI remain unchanged.

## Before creating a new Preview
- [ ] All 11 candidate workflows complete successfully at the exact SHA; record the job links. A cancelled or absent workflow is not a pass.
- [ ] Confirm candidate remains ahead of integration and has no missing base commits.
- [ ] Verify exactly four staging web configuration keys, one demo opt-in and nine explicit closed switches scoped only to candidate Preview branch. Do not inspect or copy private credentials.
- [ ] Authorized operator runs existing `scripts/sakura-cloud-readonly-preflight.mjs` locally with a separately selected staging project and independently verified least-privilege ADC. The operator must not use broad Owner credentials, change IAM/rules, print tokens or copy service-account keys. The script must report projectVerified, webAppVerified and portalClosed true; this does not authorize deployment.
- [ ] Keep Vercel protection, do not create a public bypass link. Record protected Preview deployment ID, SHA, branch, target and READY status. Never promote.

## Hosted acceptance record (not yet executed)
Record separately for Android Chrome and iOS Safari on actual devices, with synthetic fixtures only. Simulated browser tests do not replace this worksheet.

| Route | Minimal acceptance |
| --- | --- |
| /staging/academic-demo | Synthetic grade table visible; no real writes; compact mobile |
| /staging/attendance-history | Filters, synthetic status counts and navigation |
| /staging/exam-manager | Synthetic question preview, randomization and mobile layout |
| /staging/exam-monitor | Filter accessible, sample statuses, no live records |
| /staging/exam-results | Zero vs missing correctly distinguished |
| /staging/online-exam-demo | Timer, draft restoration and page-change warning; no real exam |
| /staging/qr-merit | Sample token; duplicate and expiry rejected |
| /staging/merit-approval | Shared Petals, gift ownership, house and garden, visits consent, Story/Post export, complete reset |

For each device record OS/browser, candidate URL, route, expected/observed result, pass/fail, and anonymous screenshot if needed. Avoid real student names, IDs or scores; do not include secrets in logs. Verify no horizontal overflow, no unintended external HTTP requests and no score mutations. Refresh must clear the hosted in-memory simulation. Emulator durability is tested separately; it is not wired to this Preview.

## What's New 2.0 — draft copy, not public
- Sakura Life: decorate a house, care for a pet, grow flowers, visit opted-in classmates, and enjoy four seasonal scenes.
- Shared Petals: sample shop, furniture, optional house upgrades, teacher gift events and approval rehearsal.
- Share Studio: local anonymous Story/Post PNG; no automatic posting.
- Academic tools: rehearsal screens for QR attendance, exam management/results, Sheets/ZipGrade review and grade workflows. Real writes remain off.
- SGS Auto Fill: in development; not enabled.
- Durable life records, wallet, recovery and village consent are emulator-only; production availability is not claimed.

## Final stop conditions
No production deployment, merge to main, real score write, real student data, SGS activation or cloud persistence without separately verified authorization and all acceptance evidence. If the least-privilege staging read is unavailable, stop; do not weaken controls.
