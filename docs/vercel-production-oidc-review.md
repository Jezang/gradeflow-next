# Vercel OIDC keyless integration review

## Candidate and scope

This isolated integration branch starts from PR #172 head `37dbba03ff684c2a7fb9756b0207f65d7f990346` and carries the six changed paths from PR #173 onto that dependency candidate. It does not merge any PR or target `main`. PR #173's exact SHA `9dd9e6ee3d50b0df424b75332bfbc703b65bdd1a` remains unchanged as its CI evidence point.

PR #171 already provides Preview-to-Staging OIDC and Cloud Run ADC. PR #173 adds an opt-in Production-only Vercel OIDC adapter reusing the shared Firebase Admin client construction; it does not duplicate the existing Staging adapter. The Production-only path remains disabled and is not used for Staging acceptance.

## Compatibility and CI evidence

- PR #171 Docker image build/smoke evidence is preserved on its original SHA.
- PR #172 tested SHA `8c27e61ea1d84c9bca398694c4a251f35ecc12a0` passed 9/9 workflows; its current head is documentation-only SHA `37dbba03ff684c2a7fb9756b0207f65d7f990346`.
- PR #173 passed 8/8 workflows at `9dd9e6ee3d50b0df424b75332bfbc703b65bdd1a`.
- This branch combines #172 dependency changes with #173 code and re-runs the full candidate CI. Compatibility is not accepted until these combined checks finish.
- Emulator and tests use synthetic identities/data. They do not perform live STS exchange or modify Staging/Production.

## Security boundaries and remaining gates

The adapter prechecks issuer, audience, subject, environment, timestamps and token lifetime; these checks are rejection filters, not signature verification. Google STS and the WIF provider must authenticate the token signature and enforce provider conditions. JSON credentials are rejected when OIDC mode is selected; no Production key fallback occurs.

A live Staging exchange, impersonation and refresh test is blocked until a Staging-only provider and dedicated runtime identity are separately approved and configured. No Hosted Preview or Staging IAM mutation is included here. The observed Staging policy, requested delta, rollback and acceptance plan are in [staging-vercel-oidc-policy-proposal.md](staging-vercel-oidc-policy-proposal.md).

Independent review must examine the combined PR diff, actual GCP provider/IAM export, production-isolation evidence and the #139 transaction-error boundary before any release gate changes. Keep `RELEASE_HOLD`.
