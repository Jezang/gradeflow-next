# Smart Exam pilot
Read-only CSV preview, manual column mapping until an anonymized ZipGrade export confirms the actual format. Strict five-digit roster IDs, explicit raw/target maximums and decimal rounding. Never select duplicate attempt automatically or overwrite existing differing score. No upload or persistent storage. Future release: verify real file format, student registry IDs, quiz/room scope, transaction/audit and projection sync, approval, retake policy and undo. No production changes.


## Online exam lab (synthetic preview only)
Route: /staging/online-exam-demo, available only under the existing isolated academic UI demo preview gate, with academic persistence pilots disabled. Three fixed synthetic English questions, three-minute local monotonic timer, optional fullscreen where supported, bounded visibility/fullscreen/connectivity events (200 retained), and manual submission. No camera, microphone, app inventory, browsing history, identity, grade write, network upload or persistent answer storage. Refresh/navigation discards local answers and logs.

Visibility changes and fullscreen exits are imperfect browser signals, not evidence of misconduct. Android notifications, calls, accessibility features, network loss and ordinary OS behavior may cause events; fullscreen does not prevent app switching, and the browser cannot identify other apps. The local clock is not a trustworthy server deadline; Android suspension may affect timing. Do not automatically penalize or submit a real exam based on these signals. Provide notice, accessibility accommodations, an alternative supervised assessment and teacher review before live use.

Future gates: authenticated exam assignment and attempt ownership; server-side time/deadline, answer persistence and recovery, idempotent submit, randomized questions where appropriate, teacher-controlled event review, data retention/permissions, isolated synthetic staging and real Android browser acceptance. A managed-device kiosk requires separate device provisioning and school policy. No live online exam is enabled.


## iPhone / iPad and phone layout
The demo detects standard and prefixed WebKit fullscreen support; when unavailable it runs normally without claiming a locked browser. It rechecks time, visibility and connectivity when the page resumes via pageshow/focus and listens for pagehide as an additional imperfect signal. Local time uses the greater of wall-clock and monotonic elapsed time and never moves backward; this remains a simulation, not a server-authoritative exam timer. Mobile touch targets, dynamic viewport height and safe-area spacing are used. Actual Safari/iOS and Android devices must be tested before release; browser signals may be missing when the OS terminates the page.

The scanner's mobile five-column score table previously allocated 100% width to its first three columns. The correction restores native auto table layout and a bounded horizontal scroller, readable status/action columns, single-column search controls and full-width student cards. The Chromium regression uses synthetic markup and the actual stylesheet at 320, 390 and 430 CSS pixels. It does not replace authenticated Safari/device acceptance.


## Teacher Exam Manager (authoring-only)
The protected synthetic preview route /staging/exam-manager edits an in-memory title, example room, exam period, Thai opening/closing times, duration, target score, and up to 100 four-option questions with correct choice and integer points. It validates the schedule, question data and score limits; the shuffle toggles are draft settings, not an implemented student randomizer. The private JSON export contains answer keys, is not published, and must not be given to students. Refresh clears the form. No student assignment, server-side grading, real scheduling, persistent bank or publish endpoint exists. The real design must isolate teacher answer keys server-side and validate access before serving only student-safe question data.

Return warning reliability: capture timestamps outside queued React state updaters so a timer callback cannot advance the session ahead of an already observed visibility signal. Browser tests verify the hidden transition and subsequent return acknowledgement separately. Real devices still require acceptance.
