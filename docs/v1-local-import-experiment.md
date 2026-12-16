# Local Import Assistant — fallback experiment, RELEASE_HOLD

Base 9524e0d. Separate branch; does not change Cloudflare experiment, V1.1 PR #176, V1.0 or V2. Synthetic only. No cloud resources, credentials, network or database writes.

Phase 1: reuse V1.1 parser/preview and V1 score-column ordering. Input explicit roster CSV with ID and No (one room, unique text IDs, contiguous roll numbers), score file parsed separately with mapped ID and score columns, source/target maximum. Reject entire paste column on invalid/duplicate/unknown ID or score. Zero preserved; blank/missing stays blank. Numeric XLSX IDs rejected. This is not authorization, enrollment validation or live existing-score comparison. Never paste a blank-containing column over existing grades without checking the destination; no automatic save, publish or SGS integration. No real student files in CI.

Next: local browser UI using hardened XLSX parser, no network/persistence, explicit destination and overwrite warnings, browser QA and owner review. Current commit is engine only, not a usable Mac app or released website. Cloudflare remains primary experiment until its runtime result and keyless/cost gates are evaluated.

Phase 2: standalone single HTML, hash-based script CSP, connect-src none, no storage or cloud SDK, synthetic banner, explicit scope, manual selection only. Full-column selection blocked if any missing/blank/error or no explicit destination review. This is stricter than the engine's preview output. Browser QA offline Chromium desktop/mobile; actual XLSX browser acceptance and Mac Safari/manual paste still pending. Artifact is synthetic prototype, not a production release.

Phase 2 initial CI 49827750440: 19/19 engine and offline Chromium 1280/390 passed, artifact 17014081361. Phase 3 adds ExcelJS-generated XLSX fixtures (valid text IDs, zero, first-sheet only, numeric ID rejection, formula/external/invalid ZIP) and WebKit offline QA. No UI or parser changes in this checkpoint. WebKit on Linux is not a real Mac Safari or iPhone test; actual destination paste and owner acceptance remain pending.
