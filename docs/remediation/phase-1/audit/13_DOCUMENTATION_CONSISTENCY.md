# 13 — Documentation Consistency Audit

| Document | Finding | Severity |
| :--- | :--- | :---: |
| `README.md` | Still cites P1-T01-C1 figures (`9` migrations, `27` passed + `1` skipped files, `103` passed + `27` skipped tests, `60/60` routes, `5/5` Playwright) instead of current (`10` migrations, `33` passed + `3` skipped files, `184` passed + `40` skipped, `62/62` pages, `15/15` E2E, `40` DB tests). | P2 |
| `docs/database-schema.md` | Documents `20261226000001` & `000002`, but omits `20261226000003_bug007_order_coordination.sql` columns (`receipt`, `gateway_status`, `reservation_expires_at`, `last_error_code`), partial unique indexes, and 4 coordination RPCs. | P2 |
| `docs/api-documentation.md` | Documents webhook/settlement endpoint, but does not yet list `POST /api/v1/payments/verify`, `GET /api/v1/payments/status`, or `GET /api/v1/courses/[courseId]/lessons/[lessonId]/playback`. | P2 |
| `docs/remediation/ISSUE_TRACKER.md` | Consistent for BUG-017, BUG-001, BUG-007, BUG-016, and preserves all open follow-ups (`P1-T01-CI`, external staging items). | PASS |
| `docs/remediation/phase-1/P1-T01*.md`, `P1-T02*.md`, `P1-T03*.md` | Accurately distinguish local mocked verification from external provider/staging verification. | PASS |

*Note:* Existing documents were **not** modified during this read-only audit.
