# Sakura integrated browser rehearsal
- Base: draft #102, including #95 monitor fix copied into #101. Do not merge to main.
- Local route: /local/sakura-rehearsal, development only, VERCEL != 1, Firebase mode disabled, explicit local mobile flag.
- Tests run in the existing Playwright Android Chromium and iOS WebKit projects. Browser HTTP routing permits only localhost port 3000; no actual Firebase credentials or production data.
- QR scan demo and approval studio remain separate synthetic fixtures: QR-earned points do not yet feed the approval wallet. Studio requests, costume purchase, grants, profile and achievements share the existing demo state where appropriate.
- Verify zero balance free outfits, pending reservation, expired/paused events, duplicate rejection, approval, student isolation, reload reset, reduced motion, PNG dimensions and preview route gates.
- Before real pilot: design server-issued expiring QR, authenticated roster/teacher authorization, transaction/idempotency for wallet/grade separation, protected persistent audit, consent/privacy for student sharing, verified emulator and staging acceptance. Browser demo checks are not proof of backend security.
- Keep production, SGS and real score writes disabled. Native camera and native share on physical iOS/Android remain unverified.
