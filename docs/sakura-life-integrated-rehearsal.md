# Sakura Life integrated rehearsal (not a release)

## Candidate scope
- Stack #116–127, including #122 teacher controls and #126 share studio.
- All existing hosted demos are synthetic in-memory and remain separate from the local-only Firestore emulator scripts.
- New gate requires preview target, isolated staging web config, explicit demo opt-in, all five academic write pilots off and the four student portal switches off.
- Reset both opening-balance modes: wallet, house, gifts, garden, village consent/heart state, teacher festival choice, and generated share preview. No data survives refresh in the hosted demo.
- Browser checks use loopback HTTP with external requests and mutations blocked; no actual Vercel or real Firebase proof.

## Review before any protected Preview deployment
1. Confirm exact candidate SHA, compare against the current integration branch, and review all triggered CI jobs. Do not equate untriggered workflows with success.
2. Verify branch-scoped Preview-only web configuration, the nine closed switches and explicit demo opt-in. Never copy production credentials. Retain deployment protection.
3. Independently verify the staging project, web app, and `portalConfig/student.enabled == false` using least-privilege read-only access; a missing independent read blocks hosted release acceptance.
4. Verify all eight gated routes with synthetic data only, plus 320px mobile layout and actual iOS/Android devices. Verify reset, profile/share isolation, no external HTTP mutations, and gate rejection with any student portal switch enabled.
5. Do not deploy or promote Production, merge main, open SGS, or write real scores.

## Remaining boundaries
- Durable house, premium ownership, garden, profile, backup, and village transactions have emulator tests only; UI wiring to a verified backend is not implemented.
- Real Google school authentication, multi-class and term scoping, classroom social backup, and signed backup authenticity are separate requirements.
- Browser simulation is not an actual hosted deployment. Keep the existing protected Preview unchanged unless explicitly approved.
