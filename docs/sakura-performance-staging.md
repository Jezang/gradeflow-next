# Sakura v1.0 performance evidence

## Firestore emulator on Mac

The fixture contains 30 students, four active courses in one room, and 12 assignments per course. Each student submits 75% of assignments. Each mode ran 20 sequential requests through the same read-only staff result transaction used by the hosted route. The first request uses an initialized emulator and SDK after fixture seeding. The other 19 requests provide the warm percentiles.

| Request | First request | Warm median | Warm p95 | Estimated document reads | Writes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Initial scores, including term selection | 77 ms | 30 ms | 38 ms | 166 | 0 |
| Rank-only refresh | 96 ms | 60 ms | 75 ms | 1,260 | 0 |

The estimate counts each requested point document (including misses) and each document returned by a query, with a minimum of one per query. It excludes cloud billing effects such as index-entry reads, retries and traffic from other parts of GradeFlow. Initial scores used 7 queries and 13 point-read calls, 12 of them batched. Rank-only used 58 queries and 3 point-read calls. The rank result remains on demand. A persistent aggregate would require a separate measured invalidation and privacy design.

Run against a loopback Firestore emulator with Node 22 and installed repository dependencies.

```sh
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node --experimental-strip-types scripts/student-performance-emulator.mjs
```

## Hosted acceptance

Use the staging branch and a synthetic class with an authorized staging-only administrator, a teacher, and an inactive or revoked account. Record end-to-end median and p95 on Mac and a physical mobile device, first and warm requests, and the `auth` and `source` values from `Server-Timing`. Compare the test window's hosted Firestore read/write counters against the synthetic fixture estimate. Keep credentials, student identifiers and response rows out of the measurements.

Emulator timings exclude token verification, hosted startup and network latency. The 1–2 second initial-load goal and hosted quota remain acceptance items.
