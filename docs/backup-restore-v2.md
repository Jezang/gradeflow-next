# Backup & Restore 2.0 draft

The operator tool captures a selected Firestore document set at one read timestamp. Its project-bound manifest records the source, capture time, document count and SHA-256 digest. A checksum detects corruption. Keep an independently recorded digest and restrict write access to the archive to establish provenance. Exports and detailed comparisons go to newly created owner-only files. Store them on an encrypted volume with controlled access and retention.

## Rehearse academic recovery

1. Use an isolated Firestore emulator with the release rules. Run `npm run test:recovery` under `firebase emulators:exec --only firestore --project demo-gradeflow`. The suite creates fictional students and scores and removes its records. The same synthetic Firestore rehearsal can run against an independently confirmed existing staging project using `GRADEFLOW_RECOVERY_STAGING_PROJECT=<project> node --experimental-strip-types --test tests/recovery-v2.test.mjs` and Application Default Credentials. It requires the existing staging portal configuration to be enabled and does not set it.
2. Prepare a private JSON array of selected document paths. Include the complete academic dependency set for each recovery unit, including course, term, subject, room, roster, student, work and referenced score audit when relevant. A staff profile referenced by a course must already exist and be active. Limits are 400 documents and 3 MiB per manifest. Keep related records in the same recovery unit. Rehearse all units and dependencies before considering a hosted restore. An exact selection is required for completeness.
3. Run `node --experimental-strip-types scripts/recovery-v2-cli.mjs export PROJECT scope.json archive.json`. For the v1 format, select reviewed academic rows from the original file into a separate v1-format input and use `convert PROJECT selection.json archive.json`. Preserve the original and its recorded digest. The converted timestamp records conversion, and the digest covers the reviewed selection from that time forward.
4. Run the same CLI with `preview PROJECT archive.json preview.json`. Review creates, unchanged records, conflicts and portal inventory with the data owner. The preview fingerprint ties the action to the manifest and observed Firestore revisions. Existing differences, missing dependencies and attempts to recreate a student with an existing portal owner require investigation.
5. Quiesce writers, including portal auto-sync and enrollment jobs, and capture a current recovery point before exercising `apply PROJECT archive.json PREVIEW_APPROVAL` on the emulator. Apply atomically creates only missing records and the journal. Inspect the scores, timestamps, audit trail and unrelated accounts. A lost response can be retried using the same fingerprint. It returns the original result.
6. Withdraw any projections created after recovery before trying `rollback PROJECT APPROVAL`. Review changes in other collections that may rely on the recovered records. Rollback atomically removes only journaled creations and stops if a recovered record changed, a checked academic child was added, or a recovered student now has an owner. Keep the previous deployment and a separately verified data recovery point available. An application deployment rollback cannot roll back Firestore.
7. Use an IAM identity with Firestore document read permissions for export and preview, and a temporary writer for an approved rehearsal. Keep this separate from application, Firebase Auth and billing identities. The CLI admits hosted reads and emulator writes. The synthetic staging entry point uses create-only fixtures under a fresh namespace, with an explicit staging project check. Before authorizing real recovery, agree how the named operator, source digest, approval, change window, result and rollback are recorded in the incident log. Restrict the Firestore operation journal to server-side access.

## Portal and account reconciliation

- Compare the published terms and work projections with the manifest. Use the current trusted publisher or existing auto-sync for an already-published term after checking the reciprocal UID and student mapping, enrollment, term and source scores. Require explicit publication approval when a term is absent. A lost and a withdrawn term can look identical in Firestore.
- Account inventory records student ID, UID and binding status. The current student sign-in model also depends on Firebase Auth identity, provider and claims, Firestore owner and binding, application login verifiers and onboarding state. The archive carries neither password verifiers nor activation material, Firebase Auth records or claims. Credential versions and authentication cutoffs are excluded from inventory.
- With an intact Auth identity and reciprocal ownership, verify the student through the institution and use the existing administrator credential recovery to issue a fresh credential through the approved private channel. Confirm the old credential and session fail, the new session sees its own data, and the other student's access remains isolated.
- If an Auth identity or reciprocal mapping is lost, hold the account for manual review. Compare a separately protected account inventory, provider identities, UID, owner and role records. A vetted Identity Platform/Firebase Auth recovery process would require tightly controlled storage and a separate rehearsal. Keep any Hash/SCrypt configuration and application verifiers in separately authorized encrypted storage if restoring old credentials is a requirement. Importing Firebase Auth users alone does not recover GradeFlow verifiers. For a no-managed-backup option, keep a sanitized, encrypted UID inventory and implement a reviewed disabled-first relink and new-credential issuance flow. That option restores access after identity proof and requires its own tests.
- A periodic manual Firestore export of approved complete selections can use existing document quota if it fits. Separate batches have separate read timestamps. A consistent multi-batch recovery point requires writers to remain quiesced for the capture. Managed Firestore backups and PITR require billing. See the [Firestore pricing](https://firebase.google.com/docs/firestore/pricing) and [Firebase Auth import/export](https://firebase.google.com/docs/cli/auth) documentation.


## Encrypted recovery archive (recommended operator workflow)

The sealed format uses AES-256-GCM with a fresh 96-bit random nonce and a 128-bit authentication tag. The inner project-bound manifest and checksum are validated after authentication. A wrong key, changed ciphertext, malformed envelope or different target project fails closed. No student document content or project ID is stored in cleartext in the sealed envelope. Archive filenames, sizes, scope inputs and preview reports may still disclose information.

On a trusted POSIX operator machine, prepare separate owner-only directories on encrypted storage, outside the Git checkout. Use placeholders below for paths you control. Keep the key in independently protected storage, with a separately safeguarded recovery copy; losing the key makes the archive unrecoverable. Do not upload keys, scope lists, reports or archives to GitHub, Vercel, chat, CI artifacts or public storage.

```sh
umask 077
node --experimental-strip-types scripts/recovery-v2-cli.mjs generate-key /private/keys/gradeflow-recovery.key
export GRADEFLOW_RECOVERY_KEY_FILE=/private/keys/gradeflow-recovery.key
node --experimental-strip-types scripts/recovery-v2-cli.mjs export-encrypted PROJECT /private/scope.json /private/backup.sealed.json
node --experimental-strip-types scripts/recovery-v2-cli.mjs preview-encrypted PROJECT /private/backup.sealed.json /private/preview.json
unset GRADEFLOW_RECOVERY_KEY_FILE
```

- The encrypted export and conversion commands write an encrypted archive directly, without an intermediate plaintext archive. The key file contains exactly 32 random bytes, must be a regular owner-only file, and is not printed. Existing destination files are never overwritten. Keep the key path separate from backup files. Review key access and rotation with the institutional data custodian.
- `convert-encrypted PROJECT reviewed-v1.json backup.sealed.json` accepts a reviewed legacy selection. The original input and scope remain sensitive. The preview report is not encrypted by this tool and must remain in protected storage; do not copy document paths or approval details into public logs.
- `apply-encrypted PROJECT backup.sealed.json PREVIEW_APPROVAL` is still emulator-only. Hosted apply and rollback remain disabled. The encryption layer does not authorize writes or restore Auth accounts, and an authenticated archive does not prove that its original capture scope was complete.
- Test key retrieval, archive integrity and full synthetic recovery before declaring a recovery point usable. A set of separately captured manifests needs a documented complete scope and a quiesced capture window. No production backup, account restoration, PITR or billing activation is implied by adding this feature.


## Read-only account reconciliation rehearsal

`scripts/recovery-account-review.mjs` provides `inspectStudentRecovery(db,auth,manifest,studentId)`, currently exercised by the isolated Auth and Firestore integration suite. Supply an authenticated, independently approved manifest from the same project and an individually reviewed student record. The helper validates the manifest, requires reciprocal archived mappings, checks current roster uniqueness, ownership, binding, staff profile, alias reservation, login verifier ownership and Auth identity/alias/provider/claims. It returns only a status; it never returns a password, token, verifier, private activation proof or identity data. It does not modify Auth or Firestore.

| Status | Interpretation / next step |
| --- | --- |
| intact-mapping | Structural checks passed at read time; verify the student through the institution before any separately authorized credential recovery. Not a sign-in test. |
| verifier-missing | Review missing login verifier; existing recovery may issue a fresh credential after identity proof. |
| enable-unconfirmed | Identity disabled or activation not confirmed; review before any enable or recovery. |
| archived-inactive / currently-inactive | Do not reactivate automatically. |
| mapping-missing | Hold for manually reviewed ownership reconciliation. |
| identity-missing | Hold for separately reviewed disabled-first identity recovery. |
| manual-review | Missing archive evidence, invalid record, alias collision, conflicting ownership, privileged identity or other inconsistent state. Do not relink. |

Auth and Firestore are independent services: a read-only observation is not an atomic authorization or proof of current identity, completeness or eligibility for restore. Do not use this helper as a write gate. A future relink operation must recheck all claims and mappings under a separately reviewed recovery protocol and demonstrate that stale sessions remain denied. No production invocation or write entry point is introduced by this change.


## Offline recovery-set audit

The operator can compare a privately reviewed list of expected document paths with up to 40 authenticated encrypted recovery units (maximum 400 rows per unit, 12,000 distinct expected paths). The scope and file list are JSON arrays of strings kept in protected storage. Use the same independently safeguarded recovery key for these units:

```sh
node --experimental-strip-types scripts/recovery-v2-cli.mjs audit-encrypted-set PROJECT /private/expected-scope.json /private/archive-list.json
```

This command does not connect to Firebase. It validates each sealed archive, rejects repeated units and foreign projects, reports aggregate counts of missing/unexpected paths, overlapping/conflicting records, missing per-unit academic dependencies, reciprocal account/projection inventory gaps, external staff profile references, legacy units and distinct capture timestamps. It exits nonzero on structural mismatch, but an exit code of zero does **not** establish readiness. Review the aggregate result and independently check every external profile, writer quiescence, source scope, account state, dependency and recovery rehearsal. A shared timestamp at millisecond precision is not proof of a common database snapshot. An exact scope match cannot prove that the expected scope itself includes all live data; the tool always reports fullRecoveryPointVerified=false. No individual paths or credentials are printed. No hosted writes or Auth restoration are authorized by this audit.

The synthetic disabled-first Auth loss rehearsal tests fixture-only recovery using existing administrator credential issuance, preserving UID and score while denying stale credentials and cross-account access. It is not an operator relink implementation. Real identity and mapping loss still require a separately authorized, reviewed recovery protocol.


## Discover candidate scope without reading document fields

On a trusted operator machine with least-privilege read access, use the new bounded, read-only command to list candidate document paths for known academic, account-mapping and published-projection collections. First confirm the exact project, the read quota and the institution's authorization. For hosted reads the project must also match the explicit local environment variable:

```sh
umask 077
GRADEFLOW_RECOVERY_SCOPE_PROJECT=PROJECT node --experimental-strip-types scripts/recovery-v2-cli.mjs discover-scope PROJECT /private/candidate-scope.json
```

The output file is created once with owner-only permissions; it contains document IDs and must stay on protected storage. Do not post it in chat or GitHub. Only aggregate counts are printed. The command selects document paths rather than fields, includes orphan descendants of known collection groups, and aborts if more than 12,000 documents are scanned. Firestore read operations still count against quota; the cap is not a billing guarantee. An excluded-root count indicates that other collections exist; it does not classify their importance or count all documents in them. Unrecognized nested collection names are not enumerated. Staff profiles, portal configuration, advisor assignments, Auth identities, verifiers and onboarding state require separate review and recovery controls. No credentials are read by this discovery command.

This is a candidate scope, not a verified full recovery point. Independently review the schema and excluded collections, group the required academic dependencies into complete units, coordinate a quiesced capture window, then export and audit encrypted units as described above. The discovery transaction is not the export transaction. Its results do not prove consistency of subsequent captures. Do not start production capture without a reviewed scope, adequate quota, secure storage and independent key custody. No production read or write is implied by this code.
