# Phase 8 dependency audit and remediation status

Date: 2026-12-06  
Scope: isolated Draft PR #172, branch `security/phase8-dependency-audit-remediation`. No Production or V1 dependencies, IAM, Firestore Rules, data, Billing or hosted services were changed.

## Baseline findings

The baseline lockfile audit found 20 vulnerable package nodes in the production dependency tree: 5 high and 15 moderate. The full tree added one high-severity development-only node (`@firebase/rules-unit-testing`).

The affected production packages were:

- High: `@firebase/firestore`, `@firebase/firestore-compat`, `@grpc/grpc-js`, `firebase`, `postcss`.
- Moderate: `@google-cloud/firestore`, `@google-cloud/storage`, `archiver`, `archiver-utils`, `exceljs`, `firebase-admin`, `gaxios`, `glob`, `google-gax`, `next`, `retry-request`, `rimraf`, `teeny-request`, `uuid`, `zip-stream`.

The audit workflow records exact installed versions, dependency paths, severity, advisory ranges, and whether each package is present in the production tree or is development-only.

## Candidate audit and compatibility

On candidate `7cadc24fba7fb88a46d00b46b9368fbae0305157`, the full and production-tree audits reported 0 high and 6 moderate findings. The remaining advisory chain is `archiver`, `archiver-utils`, `exceljs`, `glob`, `rimraf`, and `zip-stream`. The available npm fix for this chain proposes a major ExcelJS upgrade, so it requires a compatibility review before adoption.

That candidate passed 7 of 8 regular PR workflows. The Firestore security workflow failed the keyless Auth/Firestore emulator test with `invalid jwt` while writing to Firestore. This is a failed compatibility gate and remains unresolved.

The direct `@google-cloud/firestore` package was then narrowed to `8.7.1` and its lockfile synchronized at `663939e0ff4727572681d51e2fd29f75620d48b8`. GitHub marked checks for that bot-generated lock-refresh commit as `action_required` before starting any jobs. Therefore, the 8.7.1 candidate has no audit or compatibility result yet. Keep the PR Draft until checks run and all remaining advisories and regressions are reviewed.

## Current disposition

- No dependency candidate is approved for merge.
- No Billing, cloud service, deployment, Production change, SGS or real score write occurred.
- `RELEASE_HOLD` remains active.
