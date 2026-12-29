# Phase 02 - Repeatability and Performance Measurements

| Metric | Round 1 (`127.0.0.1:55432`) | Round 2 (`127.0.0.1:55433`) | Delta |
|---|---:|---:|---:|
| `initdb` | 10,391 ms | 12,784 ms | +2,393 ms |
| `postgres.exe` startup | 3,748 ms | 3,851 ms | +103 ms |
| Group A (`nexorium_ci_test`, 49 tests) | 70.25s (wall 74.94s) | 57.91s (wall 63.85s) | -12.34s |
| Group B (`nexorium_worker_test`, 20 tests) | 31.52s (wall 37.10s) | 26.19s (wall 30.08s) | -5.33s |
| Group C (`nexorium_events_test`, 5 tests) | 5.48s (wall 11.77s) | 4.02s (wall 8.96s) | -1.46s |
| Total Test Exec Time (A+B+C) | 107.25s | 88.12s | -19.13s |
| Total Pass / Fail / Skip | **74 / 0 / 0** | **74 / 0 / 0** | Identical |
| Clean Shutdown / Dir Removal | Exit 0 / `True` | Exit 0 / `True` | Identical |

Zero flakes, zero timeouts, zero inconsistent results across both completely clean clusters.
