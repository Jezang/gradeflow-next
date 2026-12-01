# Sakura SGS Assistant — offline rehearsal v0.2.0

Experimental Chrome/Edge Manifest V3 extension. This package runs only inside its own popup, requests no browser or host permissions, has no content script/background worker, and does not connect to SGS, GradeFlow, Firebase or any remote service.

## Manual rehearsal on desktop Chrome or Edge
1. Obtain the branch and keep the entire `extensions/sgs-rehearsal` folder together.
2. Open `chrome://extensions` or `edge://extensions`, enable Developer mode, choose Load unpacked and select that folder.
3. Open Sakura SGS Assistant, choose "โหลดตัวอย่าง", select any proposed cells, confirm and choose "ทดลอง Auto Fill".
4. The synthetic three-student grid changes only the selected cells. Repeat to see matching values skipped.
5. Use "จำลองคะแนนขัดแย้ง" and confirm all cells to see the entire rehearsal stop without changing any value.
6. Use "เริ่มใหม่" to clear the in-memory rehearsal.

The optional file picker only accepts the explicit synthetic DEMO scope and synthetic IDs. Never load actual student data into this rehearsal. No storage or credential access. Closing the popup discards the rehearsal.

## Next gate
This is not a production browser adapter. Before enabling any real host permissions, confirm the actual SGS URL, inspect its authorized current DOM, validate course/term/room/subject and complete roster, verify editable score fields and their maxima, and test autosave and readback. Real external autosaving pages cannot be assumed to provide atomic rollback; stop on divergence and report partial outcomes. Do not auto-submit, bypass login or collect passwords. No deployment, store publication or manual browser installation is asserted.

## English qualitative rehearsal
Choose the assessment mode, load the synthetic example and select individual cells from characteristic and reading/thinking/analysis/writing items 2, 4 and 5. Only integer levels 0–3 are accepted; zero is a real value and blank is distinct. Other criteria are preserved. Switching modes clears the in-memory grid and selection. The separate assessment-demo schema is intentionally rejected in score mode and vice versa. No real assessment export adapter, SGS DOM mapping or persistence is implemented; the reading grid is hypothetical until the actual authorized page is verified.
