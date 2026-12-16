# Cloudflare V1.1 compatibility experiment — RELEASE_HOLD

Base: 9524e0d7322dc96fec8f08b00db505abaffd3c2f (9/9 Vercel-oriented CI). Branch: experiment/v1-cloudflare only. Existing Vercel and Cloudflare Worker remain untouched.

Read-only Cloudflare preflight: existing gradeflow-next Worker has ASSETS and WORKER_SELF_REFERENCE bindings, nodejs_compat and global_fetch_strictly_public; latest listed deployment 38be9a46-c85f-4acd-9280-fea5e0a2c391 (2026-11-25), no build triggers returned. Build-minute limit not reached; subscription read denied 403, so account plan and costs remain unverified.

Phase 2 tests the existing app with OpenNext 1.21.1 in an ephemeral GitHub Actions runner. The adapter version is pinned for this experiment; existing package.json and deployment config are unchanged. The build may download public dependencies/fonts (no credentials). Local preview runs in a Linux network namespace with loopback only and a cleared environment; no Firebase access, no cloud deployment, no cloud resources, no secrets. The adapter may generate local configuration in the disposable checkout; do not commit or deploy it. Smoke checks teacher login HTML and disabled import/portal/release/LINE/contact routes. No real authentication, transaction, mobile, performance or hosted acceptance is implied. A failed build/preview is a compatibility finding, not permission to weaken gates.

Known blockers: Next config and Student Portal require Vercel identity; import adapter requires Vercel OIDC and production origin; Firebase Admin SDK and Google Firestore client require runtime compatibility; no Cloudflare outbound workload identity to Google has been validated. Workers Free documented limits (3 MB gzip, 10 ms CPU, 50 subrequests per invocation) must be assessed, not assumed sufficient for 50-row import. No private key fallback, no IAM or billing changes, no production or staging data. Keep existing V1.0 live and PR #176 frozen. No deployment until independent approval.

References: https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/ ; https://opennext.js.org/cloudflare/get-started ; https://developers.cloudflare.com/workers/platform/limits/
