# Staging Vercel Preview WIF policy proposal

**Approval required before applying any item.** This document records a read-only snapshot and a proposed Staging-only delta. No provider, service account, IAM binding, Billing, Hosted Preview or deployment was created.

## Read-only snapshot

Authenticated Cloud Shell inspection on 2026-12-06; active project in the shell was `gradeflow-next`.

| Item | Observed state |
| --- | --- |
| Staging project | `radeflow-next-staging`, project number `560345656632`, ACTIVE |
| WIF pool | `phase8-acceptance`, ACTIVE |
| Providers in pool | `qa-github` and `release-github`, both GitHub issuer `https://token.actions.githubusercontent.com`; no Vercel provider appeared in the returned active-provider list |
| QA provider | Maps `google.subject=assertion.sub`, `attribute.lane='qa'`; restricted to repository ID `1485373590`, owner ID `288243222`, `refs/heads/acceptance`, exact QA workflow, `phase8-qa` environment and `workflow_dispatch` |
| Release provider | Same immutable repository/owner/ref constraints, exact release workflow, `phase8-release` environment and `workflow_dispatch` |
| QA and release probe impersonation | Each probe service account has `roles/iam.workloadIdentityUser` only for its respective pool `attribute.lane` principal set. The project-IAM filters returned no project role for either probe account. |
| Existing runtime account | `gradeflow-staging` has project roles `roles/datastore.user` and `roles/firebaseauth.admin`; its service-account-level policy returned no bindings. This is broader than a dedicated Preview identity should inherit by default. |
| Release-probe key metadata | One `SYSTEM_MANAGED` / `GOOGLE_PROVIDED` key metadata row was returned (created 2026-12-06T04:09:09Z; expiry 2028-12-05T04:09:09Z); the user-managed key query returned no rows. This is not evidence of a user-managed JSON private key. Nothing was revoked or read as secret material. |
| Production cross-project check | Production runtime service-account policy returned no direct bindings; the Production project IAM filter returned no member matching the Staging project ID or pool project number. This is partial evidence, not proof against inherited, resource-level, intermediary, or Vercel-environment paths. |

The active-provider output omitted `oidc.allowedAudiences`; an explicit accepted audience was therefore not confirmed. The full project policy output is not reproduced as a complete export, and inherited/folder/org policies were not exhaustively tested. Treat this as an evidence-backed partial snapshot, not a full policy attestation.

## Proposed Staging-only diff

### Provider

Add one new provider `gradeflow-vercel-preview` to the existing `phase8-acceptance` pool. Do not alter or broaden either GitHub provider.

- Issuer: `https://oidc.vercel.com/jezang`
- Vercel project ID: `prj_Akhv5s3QWwOGskSnaLEN0Vls0s9M`
- Vercel team ID: `team_iwyfEFTrRhJD5gESMZU14D6F`
- Expected subject: `owner:jezang:project:gradeflow-next:environment:preview`
- Attribute mappings: `google.subject=assertion.sub`, `attribute.owner_id=assertion.owner_id`, `attribute.project_id=assertion.project_id`, `attribute.environment=assertion.environment`
- Attribute condition:
  `assertion.owner_id == 'team_iwyfEFTrRhJD5gESMZU14D6F' && assertion.project_id == 'prj_Akhv5s3QWwOGskSnaLEN0Vls0s9M' && assertion.environment == 'preview' && assertion.sub == 'owner:jezang:project:gradeflow-next:environment:preview'`
- Audience must match the token actually supplied by the Vercel runtime. The normal team-scoped audience is `https://vercel.com/jezang`; the Google provider's default audience is its full provider resource name. Before approval, verify which audience the existing request-token header supplies. Set exactly that single audience; do not use a wildcard or omit audience validation.

Vercel's documented token claims include `owner_id`, `project_id`, `environment`, and a subject containing team slug, project name and environment. Google recommends restricting provider conditions and granting impersonation to specific principals. Those documented formats inform this proposal; the actual runtime token has not been captured or exchanged.

### Runtime service identity and grants

Create a dedicated Staging-only service account `gradeflow-vercel-preview`; do not reuse `gradeflow-staging` or a Production identity.

Add a single service-account IAM binding:
- Role: `roles/iam.workloadIdentityUser`
- Member: the single WIF subject principal for the Preview subject above, using Staging project number `560345656632` and pool `phase8-acceptance`.

Add data-plane permissions only after route/API call inventory confirms they are required. The current Staging runtime account has `roles/datastore.user` and `roles/firebaseauth.admin`; those are a reference for testing, not automatic inherited grants. No role for Rules administration, project IAM, service-account key management, or Production access is proposed. The Rules deployment identity remains separate; existing GitHub release lane is unchanged.

### Exact before/after summary

| Resource | Current observed | Proposed after approval |
| --- | --- | --- |
| `phase8-acceptance` providers | 2 GitHub providers | Existing providers unchanged + one Vercel Preview provider with exact issuer/audience/subject/owner/project/environment checks |
| `gradeflow-vercel-preview` service account | Absent | New dedicated Staging identity |
| Preview subject impersonation | No Vercel provider/binding observed | One `roles/iam.workloadIdentityUser` binding on the dedicated SA for the exact Preview subject |
| Dedicated runtime project roles | No dedicated SA exists | Only route-verified minimum Firebase Auth/Firestore roles; no Rules/IAM/key-management/Production permissions |
| `phase8-qa` / `phase8-release` providers and probe bindings | Existing scoped GitHub lanes | No change |
| Production IAM, credentials, Firestore Rules | Not changed in this review | No change |

## Rollback proposal

Before an approved rollout, export the entire Staging project IAM policy, the target service-account policy, and the pool/provider configuration. Record their resource etags and hashes in the review packet.

If the Staging test fails, remove only the Preview subject's `roles/iam.workloadIdentityUser` binding from the dedicated Staging account, remove only the newly added Vercel provider, and turn off the candidate Preview mode. Remove any newly granted Staging project roles only if the export confirms they were added by this change and no other workload uses them. Retain the service account disabled/quarantined until its dependencies are checked; do not delete it as an automatic rollback step.

Do not alter the existing GitHub QA/release lanes, release-probe key metadata, Production IAM/keys, Firestore Rules, V1, Billing, or deployments during rollback.

## Acceptance plan after explicit approval

1. Confirm a protected Vercel Preview deployment and synthetic Staging project config; no Production Firebase variables or credentials.
2. Exchange a real Preview token through Google STS; verify expected issuer, audience, subject, owner ID, project ID, and environment without logging token bytes.
3. Call IAM Credentials for the dedicated SA and verify delegation chain and only expected roles.
4. Exercise Firebase Auth/Firestore with synthetic records; verify read/write behavior only within approved Staging data.
5. Verify fresh request-token supplier calls across separate requests and after exchanged token expiry; assert errors fail closed and never fall back to a JSON key.
6. Negative cases: wrong issuer, audience, subject, owner/project ID, Preview vs Development/Production environment, not-yet-valid/expired token, wrong provider, and missing impersonation grant.
7. Run a Production-isolation check from the same federated identity and confirm STS/impersonation/API denial; retain Audit Log metadata only, never secrets or user data.
8. Independent reviewer signs the exact exported policy diff and run evidence. `RELEASE_HOLD` stays until all required gates pass.

Synthetic emulator tests can run in this Draft PR. Real STS, impersonation, expiry/refresh and hosted runtime acceptance cannot run before the Staging change and Hosted Preview scope receive separate approval.
