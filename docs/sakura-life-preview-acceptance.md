# GradeFlow Next 2.0 — Protected Preview acceptance worksheet

**Candidate only, not a release.** PR #128, SHA `ba3a880848b2d2a787bc5ae63d6e54429c3e7741`.
This worksheet is on a separate documentation branch so the candidate SHA and its CI remain unchanged.

## Before creating a new Preview
- [ ] All 11 candidate workflows complete successfully at the exact SHA; record the job links. A cancelled or absent workflow is not a pass.
- [ ] Confirm candidate remains ahead of integration and has no missing base commits.
- [ ] Verify exactly four staging web configuration keys, one demo opt-in and nine explicit closed switches scoped only to candidate Preview branch. Do not inspect or copy private credentials.
- [ ] Authorized operator runs existing `scripts/sakura-cloud-readonly-preflight.mjs` locally with a separately selected staging project and independently verified least-privilege ADC. The operator must not use broad Owner credentials, change IAM/rules, print tokens or copy service-account keys. The script must report projectVerified, webAppVerified and portalClosed true; this does not authorize deployment.
- [ ] Keep Vercel protection, do not create a public bypass link. Record protected Preview deployment ID, SHA, branch, target and READY status. Never promote.

## Operator-only independent staging read

This is a local, read-only check, not a deployment. Use the reviewed candidate checkout at SHA `ba3a880848b2d2a787bc5ae63d6e54429c3e7741`. A separately authorized operator must already have Application Default Credentials with only the read permissions needed to inspect Firebase project metadata, the registered web app configuration, and the Firestore document. Do not grant new roles as part of this worksheet. Do not use Owner credentials or copy a service-account key.

The four browser-public staging web config variables must be populated in the local environment from the verified candidate configuration; do not print their values. Confirm the selected project is `radeflow-next-staging` (the exact project ID has no initial g). Do not source production environment files. The script refuses to run inside Vercel or with emulator host variables set.

From the reviewed local checkout, with the required dependencies installed, run:

```sh
GRADEFLOW_STAGING_CLOUD_READONLY=true \
GRADEFLOW_VERIFIED_STAGING_PROJECT_ID=radeflow-next-staging \
node --experimental-strip-types scripts/sakura-cloud-readonly-preflight.mjs
```

Expected output (only if all three GET checks actually succeed):

```json
{"projectVerified":true,"webAppVerified":true,"portalClosed":true,"operation":"GET only","deploymentAuthorized":false}
```

Record the candidate SHA, selected project, time, operator role (not email or credentials), and only the five result fields. If credentials are unavailable, read access is denied, the document is absent, or its value is not explicitly the boolean false, mark the check BLOCKED. Do not change Firestore, IAM, rules or configuration to make the check pass. A console screenshot or prior user confirmation can document the observed gate but is not an independent execution of this check.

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
