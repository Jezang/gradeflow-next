# Sakura integrated browser rehearsal
- Base: draft #102, including #95 monitor fix copied into #101. Do not merge to main.
- Local route: /local/sakura-rehearsal, development only, VERCEL != 1, Firebase mode disabled, explicit local mobile flag.
- Tests run in the existing Playwright Android Chromium and iOS WebKit projects. Browser HTTP routing permits only localhost port 3000; no actual Firebase credentials or production data.
- The original standalone QR demo remains independent. The approval studio now includes a separate integrated QR control using the same fixed synthetic session and a shared attendance ledger. Validated check-ins credit the same balance used for score reservations, approvals and costume purchases. The zero-start mode removes preloaded fixture balances. All state is in-memory; no server trust or persistence.
- Verify zero balance free outfits, pending reservation, expired/paused events, duplicate rejection, approval, student isolation, reload reset, reduced motion, PNG dimensions and preview route gates.
- Before real pilot: design server-issued expiring QR, authenticated roster/teacher authorization, transaction/idempotency for wallet/grade separation, protected persistent audit, consent/privacy for student sharing, verified emulator and staging acceptance. Browser demo checks are not proof of backend security.
- Keep production, SGS and real score writes disabled. Native camera and native share on physical iOS/Android remain unverified.

- Unified wallet tests verify 0 → 5 → 0 for a score approval and 0 → 2 → 0 for a costume purchase, rejection of replay even after spending, and isolation by student.
