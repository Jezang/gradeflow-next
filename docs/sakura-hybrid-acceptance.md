# Sakura Hybrid — acceptance checklist (PR #66)

Do not merge or promote a Preview deployment to Production. The deployed academic baseline is 594b4558. Verify the final PR head and CI before release.

## Synthetic student UI
Open the exact READY Preview for the final head, at /student. Expand เลขทดลอง (ข้อมูลสมมติ), choose a sample, and press ดูคะแนน.
- 00001: 3/4 submitted (75%), 18/30 graded points, 1 Champion, 2 graded (including a zero), 1 pending, 1 missing. Optional ranks: room 3, overall 6.
- 00003: 4/4 submitted (100%), all graded, 3 Champions; short petal animation; no missing/pending.
- 00004: no work, no 100% celebration, 0 Champions, ranks unavailable.
- Click each work status, then ทั้งหมด. Confirm counts and lists agree.
- Switch each appearance mode, reload, confirm local preference. Enable OS reduced motion and verify no blossom/petal animations.
- Verify at 320, 390, 768 and 1440 CSS px; no horizontal page overflow, readable Thai, visible focus, bottom navigation clear of safe area.

## Teacher workspace (staging only)
Sign in using an approved fictional staff account. Verify keyboard menu search (Cmd/Ctrl+K), teacher/admin views, QR scanner on iPhone, and table/card switching. Use synthetic data only. Confirm score 0, duplicate submission rejection, autosave only after successful persistence, status feedback and history. Check PDF/print independently. Never use a real student ID in Preview.

## Contact settings — staging rules first
1. Open the Firebase project **radeflow-next-staging** (not gradeflow-next).
2. Compare currently published staging rules with this branch. Apply the complete reviewed firestore.rules from the exact final PR head only after CI passes. If staging differs unexpectedly, stop rather than overwrite. No Production rules or credentials.
3. Verify the exact Preview hostname is authorized in staging Authentication if necessary.
4. Sign in as an active admin and select ติดต่อคุณครู. Confirm all contact channels begin hidden for a new record.
5. Enable fictional school contact channels only. Use an example.org email, a non-real test link with an approved hostname, and do not call test phone numbers. Verify malicious URLs, unauthorized writes, and unexpected fields are rejected. Never publish personal contact details during testing.
6. Save, reload, verify enabled channels display; disable each and save; ensure disabled values are removed from the public document publicSchoolContact/teacher. No student records or credentials in this document. Verify normal teacher cannot edit.
7. Clean up the fictional contact record after testing. If all channels are disabled, the contact card should be absent.

The synthetic grade lookup requires no Firebase Admin credential. The staff lookup and teacher workspace need isolated staging configuration; do not copy production credentials. Deploying rules to the actual staging project and testing authenticated browser behavior require authorized access. No Billing changes.

## Release gate
All eight CI workflows pass on exact final head, Vercel Preview READY on same head, visual and staging contact acceptance complete, explicit approval before Production. Existing staff-only real grade authorization must remain intact. No student identity rollout in this UI release. Preserve prior production deployment for rollback. Production rules changes require separate review and explicit approval; they must add only the isolated contact document permissions.
