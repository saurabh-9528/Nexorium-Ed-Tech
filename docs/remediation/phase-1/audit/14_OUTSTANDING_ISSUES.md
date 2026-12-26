# 14 — Outstanding Issues & Follow-Up Register

| ID | Task | Priority | Status | Description |
| :--- | :--- | :---: | :--- | :--- |
| BUG-017 | P1-T01 / C1 | P1 | Locally Verified | Atomic webhook settlement & second-capture reconciliation (27/27 DB tests pass). |
| BUG-001 | P1-T02 | P0 | Locally Verified | Razorpay Standard Checkout, server verification & status sync (mocked locally). |
| BUG-007 | P1-T02-F1 / C1 | High | Locally Verified | DB-backed order coordination, `receipt` recovery & preflight (40/40 DB tests pass). |
| BUG-016 | P1-T03 | P0 | Locally Verified | Fail-closed RS256 Mux signing, playback API & `LessonVideoPlayer` (19 unit + 5 E2E pass). |
| P1-T01-CI | Follow-up | P2 | Open | CI workflow for PostgreSQL-backed payment suites & read-only audit/preflight scripts. |
| EXT-RZP-1 | External | P0 | Pending | Hosted Razorpay test-mode checkout & webhook delivery verification on staging. |
| EXT-RZP-2 | External | P1 | Pending | Live Razorpay test-mode `GET /v1/orders?receipt=...` recovery verification. |
| EXT-DB-1 | External | P0 | Pending | Staging migration sequence (`000001` → `000002` → BUG-007 preflight → `000003`). |
| EXT-DB-2 | External | P1 | Pending | Run `bug017-reconciliation-audit.sql` on staging prior to rollout. |
| EXT-MUX-1 | External | P0 | Pending | Verify Mux assets enforce `playback_policies: ["signed"]` and active signing key. |
| EXT-MUX-2 | External | P0 | Pending | Verify real Mux-hosted signed playback & expired-token rejection on staging. |
| BUG-022 | Phase 2+ | P2 | Open (Deferred) | Full adaptive HLS player (`hls.js` / Mux Player), thumbnails/storyboards, captions, telemetry. |
| DOC-SYNC-1 | Audit P1-T04 | P2 | Open | Update `README.md`, `docs/database-schema.md`, and `docs/api-documentation.md` to reflect Phase 1 final state. |
| EXT-PROD-1 | Release | P0 | Pending | Separate manual production deployment approval & pre-migration backup. |
