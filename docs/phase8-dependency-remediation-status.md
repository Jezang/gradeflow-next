# Phase 8 dependency audit and remediation status

Date: 2026-12-06  
Scope: isolated Draft PR #172, branch `security/phase8-dependency-audit-remediation`. No Production or V1 dependencies, IAM, Firestore Rules, data, Billing or hosted services were changed.

## Baseline findings

The baseline lockfile audit found 20 vulnerable package nodes in the production dependency tree: 5 high and 15 moderate. The full tree added one high-severity development-only node (`@firebase/rules-unit-testing`).

The affected production packages were:

- High: `@firebase/firestore`, `@firebase/firestore-compat`, `@grpc/grpc-js`, `firebase`, `postcss`.
- Moderate: `@google-cloud/firestore`, `@google-cloud/storage`, `archiver`, `archiver-utils`, `exceljs`, `firebase-admin`, `gaxios`, `glob`, `google-gax`, `next`, `retry-request`, `rimraf`, `teeny-request`, `uuid`, `zip-stream`.

The audit workflow records exact installed versions, paths, severity, advisory ranges, and whether each package is in the production tree or development-only.

## Candidate findings

The current candidate uses `@google-cloud/firestore@8.7.1` and `firebase-admin@14.5.1`. The audit on commit `8c27e61ea1d84c9bca398694c4a251f35ecc12a0` reports 0 high and 8 moderate findings in both the full tree and production dependency tree. The remaining packages are `archiver`, `archiver-utils`, `exceljs`, `glob`, `google-gax`, `minimatch`, `rimraf`, and `zip-stream`. npm's reported fix for the ExcelJS/archiver chain is a major ExcelJS upgrade; do not apply it without a compatibility review. No high-severity advisory remains in this candidate's audit, but the moderate production findings remain open.

## Emulator JWT failure and resolution

The first keyless Auth/Firestore Emulator run failed because the test supplied the opaque placeholder `emulator-only-access-token` to the Firestore Emulator as though it were a JWT. Auth Emulator operations passed; Firestore rejected the malformed token with `invalid jwt`. The test now checks the keyless token supplier separately and uses the Firestore Emulator's local-only `owner` test token for emulator database operations, then restores the fixture token for Auth Emulator cleanup. Production OIDC/runtime code was not changed.

The updated candidate passed all 9 of 9 GitHub Actions workflows on `8c27e61ea1d84c9bca398694c4a251f35ecc12a0`, including dependency audit, Firestore security, prototype build and emulator checks. This verifies repository compatibility on CI for the current lockfile. It does not validate the real Vercel-to-Google token exchange or Hosted QA runtime.

## Current disposition

- PR #172 remains Draft; dependency changes require independent review before merge.
- No Billing, cloud service, deployment, Production change, SGS or real score write occurred.
- `RELEASE_HOLD` remains active.
