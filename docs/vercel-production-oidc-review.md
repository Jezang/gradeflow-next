# Vercel Production OIDC adapter — review notes

## Scope and state

This is an isolated source-code proposal on `feat/phase8-vercel-production-keyless`, based on PR #171. It introduces an opt-in `PRODUCTION_FIREBASE_AUTH_MODE=oidc` path. It does not activate the path in Vercel, change any IAM, create or alter a key, deploy, or merge. The existing certificate path remains available only when the mode is unset or explicitly `certificate`; selecting `oidc` never falls back to a JSON credential and rejects JSON credential variables.

The adapter reuses PR #171's Firebase Admin Credential/Firestore client construction pattern. #171 already has Vercel Preview → Staging OIDC and Cloud Run ADC; this change adds only the distinct Production-only mode.

## Runtime checks

- Requires the Firebase target to be exactly `gradeflow-next`, Vercel runtime marker `VERCEL=1`, `VERCEL_ENV=production`, and explicit OIDC mode.
- Pins the Vercel team issuer, audience, and exact Production subject through non-secret configuration. Requires the subject to encode `environment:production`.
- Prechecks token issuer, audience, subject, environment, `iat`, optional `nbf`, `exp`, and maximum one-hour lifetime. Preview, Development, mismatched, malformed, and near-expiry tokens fail closed.
- The local claim parser is only an early rejection filter. It does not verify token signatures. Google STS and the configured Google Workload Identity Provider must perform cryptographic issuer/audience validation and enforce attribute conditions before impersonation.
- The subject-token supplier fetches a token each time Google Auth requests a federation refresh. Google Auth manages the short-lived exchanged access token. Actual STS refresh is not proven until an approved WIF trust path exists.
- No secret values or tokens are logged.

## Staging IAM policy proposal (not applied)

This is a proposed delta, not a freshly exported IAM-policy diff. Read-only evidence recorded in #137 comment 7456971598 says the separate Staging project has a `phase8-acceptance` pool with QA/release GitHub providers, lane-specific impersonation bindings, and a long-lived release-probe key. No Vercel provider was observed in Production; the exact Staging provider mappings/conditions and project number still need a current read-back. This PR does not introduce an IAM grant or alter either existing lane. No live GCP API was changed by this branch.

| Principal / binding | Proposed Staging state |
| --- | --- |
| Vercel Production principal set | No Staging impersonation grant. Production subject is not accepted by the Staging provider. |
| Vercel Preview principal set | Allow only a narrowly scoped Staging runtime identity after exact issuer, audience, team/project IDs and `environment=preview` conditions are verified. No Production project access. |
| Staging runtime identity | Firebase Auth/Firestore runtime permissions only, scoped to the Staging Firebase project; no Firebase Rules Admin, project IAM administration, key administration, or Production access. Confirm exact predefined roles against required Admin SDK operations before approval. |
| Staging Rules deployment identity | Separate identity, invoked only by protected Rules deployment workflow; Firebase Rules deployment permission only. No runtime token grant, Firebase Auth Admin, Firestore data access, or Production permissions. |
| Long-lived service-account keys | Do not create new keys. Existing Staging key metadata must be inventoried and its consumers confirmed before any separate owner-approved migration/removal. |

### Required current-policy snapshot before approval

Capture the Staging project number, service accounts, direct and inherited IAM bindings, WIF pool/provider issuer and allowed audiences, attribute mappings/conditions, and all `roles/iam.workloadIdentityUser` / `roles/iam.serviceAccountTokenCreator` bindings. Redact key material and token values. Compare the snapshot with this proposal; the table above is not evidence that the existing policy has these exact bindings.

### Rollback proposal

Before any future approved change, export the current policy and provider condition. If a rollout fails, restore only the saved Staging bindings/provider condition and disable the candidate runtime mode through its environment configuration. Do not touch Production IAM, Production keys, Firestore Rules, or V1 credentials. This PR does not execute rollback actions.

## V1 dependency and audit log status\n\nThe read-only source review in #137 comment 7457161764 confirms the deployed V1 code at SHA `93bfbc8` reads `PRODUCTION_FIREBASE_ADMIN_CREDENTIALS_JSON` into Firebase Admin `cert()` in `lib/student-admin-sdk.ts`; multiple Student/Staff API routes call this service. Gate values remain encrypted and invocation frequency is unknown. The existing Production key must stay intact until caller/dependency mapping, review, and a separately approved migration are complete. Cloud Audit Logs have not yet been retrieved; a field-limited owner handoff was requested. No audit-log result is assumed in this proposal.\n\n## Evidence boundaries and release gate

Automated tests cover pure configuration and claim rejection, including Preview/Development, issuer/audience/subject mismatch, expiry and supplier refresh. They use synthetic JWT-shaped fixtures; they do not verify a Vercel signature or contact STS. CI regression and Firebase Emulator results are pending this Draft PR.

A real Vercel-to-Google exchange, exact provider audience/subject conditions, impersonation grant, runtime IAM isolation, and token refresh against STS remain blocked until an independently reviewed Staging policy is approved. Production Vercel OIDC remains unverified because no Production Vercel provider/trust path has been approved. Keep `RELEASE_HOLD`.
