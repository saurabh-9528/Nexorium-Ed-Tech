# Remediation Issue Tracker

This tracker records remediation work performed on Nexorium Ed Tech. Status values are deliberately conservative: work is only marked **Verified (local)** when automated evidence exists; staging/production verification is tracked separately and is **not** implied.

## Phase 1 — Payment Integrity

| Bug ID | Task ID | Priority | Title | Status | Owner | Last Updated |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| BUG-016 | P1-T03 | P0 | Protected video playback unsigned fallback & missing signed playback API/UI | **LOCALLY RESOLVED — Mux policy and hosted playback verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-017 | P1-T01 | P0 | Non-atomic Razorpay webhook settlement & enrollment activation | **LOCALLY RESOLVED — Staging migration and historical reconciliation verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-017 | P1-T01-C1 | P0 | Final hardening: second-capture reconciliation & historical consistency audit | **LOCALLY RESOLVED — Staging migration and historical reconciliation verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-001 | P1-T02 | P0 | Incomplete Razorpay Standard Checkout integration for paid course enrollment | **LOCALLY RESOLVED — External Razorpay verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-007 | P1-T02-F1 | High | Concurrent reservation, gateway recovery and cross-session protection for open `created` payment orders per `(student_id, course_id)` | **LOCALLY RESOLVED — Provider recovery and staging verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-007 | P1-T02-F1-C1 | High | Final verification: Playwright lifecycle fix, service-level concurrency, migration preflight | **LOCALLY RESOLVED — Provider recovery and staging verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-017 | P1-T01-CI | P2 | CI integration for PostgreSQL-backed payment suite and read-only audit script | **Locally Implemented (`.github/workflows/ci.yml`) — Pending first GitHub Actions run** | Engineering (AI-assisted) | 2026-12-27 |
| DOC-SYNC-1 | P1-DOC-01 | P2 | Synchronize `README.md`, `database-schema.md`, `api-documentation.md`, `architecture.md`, `security.md`, and tracker | **Resolved (2026-12-26)** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-022 | P2-T05 | P1 | Adaptive HLS player (`hls.js@1.7.5`), quality selector, durable cross-device resume (`000004`), captions & real multi-variant HLS Playwright E2E | **LOCALLY VERIFIED (`P2-T05-F1-C2`) — External Mux staging verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| P2-T05-F1 | Follow-up | P1 | Durable resume watching DONE (`000004` + `/progress` API) | **Completed (Verified in PG16)** | Engineering (AI-assisted) | 2026-12-26 |
| P2-T05-F1-C2 | Follow-up | P1 | `hls.js@1.7.5` adaptive HLS integration, normalized fixture playlists, Hindi UTF-8 captions fix & real multi-variant Chromium playback E2E | **Locally Verified — External Mux Staging Pending** | Engineering (AI-assisted) | 2026-12-26 |
| P2-T05-F1-C3 | Follow-up | P1 | Permanent UTF-8 fixture script fix, two-context cross-session resume E2E & fresh 317-test full regression | **Ready for Local Closure — External Mux Staging Pending** | Engineering (AI-assisted) | 2026-12-26 |
| P2-T05-F1-C4 | Follow-up | P1 | Final evidence completion: 48/60 executed (real click-resume at `0:12`, segment-500 recovery, quality-switch position preservation, backward seek, keyboard mute, `1920px`) & 318 passing tests | **Ready for Local BUG-022 Closure — External Mux Staging Pending** | Engineering (AI-assisted) | 2026-12-26 |
| P2-T05-F1-C5 | Follow-up | P1 | Fixed token-renewal position clobbering (`allowZero` guard + `hls.js` `startPosition`), delivered both 60-row & 25-row CSVs, `51/60` executed, `51/51` E2E (`319` total unique) | **Locally Complete — External Mux Staging Pending** | Engineering (AI-assisted) | 2026-12-26 |
| DEP-AUDIT-1 | Maintenance | P1 | 6 npm audit vulnerabilities reported by owner (2 moderate, 2 high, 2 critical) — do not run `--force`; triage separately | **External Verification Required** (offline sandbox `ENOTFOUND registry.npmjs.org`) | Owner / Engineering | 2026-12-27 |
| BUG-007-GAP-1 | Follow-up | P2 | Dedicated automated test: multiple matching gateway records on `findOrderByReceipt` | Open (source-inspected only) | Engineering (unassigned) | 2026-12-26 |
| BUG-007-GAP-2 | Follow-up | P2 | Dedicated automated test: late gateway response after reservation expiry | Open (source-inspected only) | Engineering (unassigned) | 2026-12-26 |
| BUG-007-GAP-3 | Follow-up | P2 | Dedicated automated test: payment settlement during concurrent retry | Open (source-inspected only) | Engineering (unassigned) | 2026-12-26 |
| EXT-RZP-1 | External | P0 | Hosted Razorpay test-mode checkout & webhook delivery verification on staging | Pending External | Engineering / Ops | 2026-12-26 |
| EXT-RZP-2 | External | P1 | Live Razorpay test-mode `GET /v1/orders?receipt=...` recovery verification | Pending External | Engineering / Ops | 2026-12-26 |
| EXT-DB-1 | External | P0 | Staging migration sequence (`000001` → `000002` → preflight → `000003`) | Pending External | Engineering / DBA | 2026-12-26 |
| EXT-DB-2 | External | P1 | Run `bug017-reconciliation-audit.sql` on staging prior to rollout | Pending External | Engineering / DBA | 2026-12-26 |
| EXT-MUX-1 | External | P0 | Verify Mux assets enforce `playback_policies: ["signed"]` and active signing key | Pending External | Engineering / Ops | 2026-12-26 |
| EXT-MUX-2 | External | P0 | Verify real Mux-hosted signed playback & expired-token rejection on staging | Pending External | Engineering / Ops | 2026-12-26 |
| EXT-PROD-1 | Release | P0 | Separate manual production deployment approval & pre-migration backup | Pending External | Project Manager | 2026-12-26 |

## Phase 2 — High Priority Bug Resolution

| Bug ID | Task ID | Priority | Title | Status | Owner | Last Updated |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| BUG-025 | P2-T01 | P1 | Assignment submission deadline not enforced server-side or in UI | **LOCALLY RESOLVED — Staging verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-026 | P2-T02 | P1 | Student-facing assignment submission, grades, feedback & file access missing | **LOCALLY RESOLVED — Staging verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-027 | P2-T03 | P1 | Instructor-side assignment management, submission review, file access & grading workflow incomplete | **LOCALLY RESOLVED — Staging verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-027 | P2-T03-C1 | P1 | Atomic conditional grading/resubmission DB writes, microsecond timestamp precision & stale-submission conflict UX | **LOCALLY RESOLVED — Staging verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-024 | P2-T04 | P1 | Instructor course-authoring UI missing curriculum builder, module/lesson creation & publication controls | **LOCALLY RESOLVED — Staging verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-047 | P2-T06 | P1 | College onboarding validation, unlisted college request form & path-switching cleanup | **LOCALLY RESOLVED — Staging verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-032 | P2-T07 | P1 | Notification center UX, transactional email templates & non-blocking safe dispatch | **PARTIALLY RESOLVED — Templates/UI/safe wrapper done; module event wiring & durable retry queue pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-032 | P2-T07-F1 | P1 | Durable PostgreSQL outbox (`000005`), `FOR UPDATE SKIP LOCKED` claim RPC, retry processor (`noop-local` -> `skipped`) & PG16 concurrent worker tests | **PARTIALLY IMPLEMENTED — Outbox foundation verified (48/48 PG16 DB); C1 adds repository and worker locally. Business wiring and hosted verification pending** | Engineering (AI-assisted) | 2026-12-26 |
| BUG-032 | P2-T07-F1-C1 | P1 | [Notification worker infrastructure](phase-2/P2-T07-F1-C1-worker-infrastructure.md) | Locally verified. PM review and staging pending. BUG-032 open for business wiring, remaining templates and final verification. | Engineering | 2026-12-26 |
| BUG-032 | P2-T07-F1-C2 | P1 | [Business event integration & verification](phase-2/P2-T07-F1-C2-event-integration.md) | **ALL CURRENTLY SUPPORTED EVENTS LOCALLY INTEGRATED** (`369` unique passing tests: `245` unit + `73` PG16 + `51` E2E; `000007` migration). BUG-032 remains open for C3 email templates, founder decisions, BUG-029/BUG-037 dependencies, and staging rollout. | Engineering | 2026-12-26 |
| BUG-029 / BUG-037 / BUG-014 / BUG-019 / BUG-032 / P2-T06-F1 / BUG-007-GAP-1..3 | Batch-01 | P1 | [Batch 01 completion report](../delivery/BATCH_01_COMPLETION.md) | **LOCALLY COMPLETE** (`390` unique fresh passing tests: `266` unit + `73` PG16 + `51` E2E; `15` migrations incl. `20261227000001_batch01_notification_reconciliation.sql`; `62/62` build). External provider/staging verification (`EXT-*`), `DEP-AUDIT-1`, `P1-T01-CI`, and founder decisions remain open. | Engineering (AI-assisted) | 2026-12-27 |
| P2/P3 Audit Batch (34 P2 + 2 P3) | Batch-02 | P2/P3 | [Batch 02 completion report](../delivery/BATCH_02_COMPLETION.md) / [Matrix](../delivery/BATCH_02_DEFECT_MATRIX.csv) | **21 newly resolved, 3 already resolved, 5 partially resolved, 1 external, 6 open** (`400` unique fresh passing tests: `274` unit + `73` PG16 + `53` E2E; `63/63` build; `/sitemap.xml` ISR `1h`). No new migrations; existing 15 migrations verified on PG16. | Engineering (AI-assisted) | 2026-12-27 |
| `BUG-030/031/040/041/044/045/046/049` | Batch-03 | P2 | [Batch 03 completion report](../delivery/BATCH_03_COMPLETION.md) / [Defect Matrix](../delivery/BATCH_03_DEFECT_MATRIX.csv) | **LOCALLY COMPLETE** (`402` unique fresh passing tests: `275` unit + `74` PG16 + `53` E2E; `16` migrations incl. `20261227000002_batch03_atomic_college_approval.sql`; `63/63` build; `/dashboard/admin/users` added). External provider/staging verification & founder decisions remain open. | Engineering (AI-assisted) | 2026-12-27 |
| Design System + `BUG-034` + `BUG-002` | Batch-04 | P2/UX | [Batch 04 completion report](../delivery/BATCH_04_COMPLETION.md) / [Design System](../delivery/BATCH_04_DESIGN_SYSTEM.md) | **LOCALLY COMPLETE** (`404` unique fresh passing tests: `275` unit + `74` PG16 + `55` E2E; `63/63` build; 10-viewport overflow pass; visual QA inspected). External provider/staging verification (`EXT-*`) & founder decisions remain open. | Engineering (AI-assisted) | 2026-12-27 |
| Route Inventory + `BUG-050` (16/16 READMEs) + Auth/Dashboard Polish | Batch-04-C1 | P2/UX | [Batch 04-C1 report](../delivery/BATCH_04_C1_COMPLETION.md) / [Page Inventory](../delivery/BATCH_04_PAGE_INVENTORY.csv) | **LOCALLY COMPLETE** (`406` unique passing tests: `275` fresh unit + `57` fresh E2E + `74` Batch 04 PG16; `27` actual `page.tsx` routes inventoried; `16/16` module READMEs completed; auth & dashboard shell polished). | Engineering (AI-assisted) | 2026-12-27 |
| Final QA + CI (`P1-T01-CI`) + `DEP-AUDIT-1` Doc + Fresh DB/E2E | Batch-05 | Release | [Batch 05 report](../delivery/BATCH_05_COMPLETION.md) / [Release Readiness](../delivery/RELEASE_READINESS.md) | **LOCALLY COMPLETE** (`406` unique passing tests: `275` baseline unit + **`74/74` fresh PG16 DB** across 16 migrations + **double consecutive `57/57` fresh Playwright E2E**; 14 delivery docs created; `.github/workflows/ci.yml` added). External `EXT-*`, `DEP-AUDIT-1`, CI run, and founder decisions remain open. | Engineering (AI-assisted) | 2026-12-27 |
| `DEP-AUDIT-1` Prep + Zod `z.record` + Owner PS5.1 Script | Batch-05-C1 | Maintenance | [Batch 05-C1 report](../delivery/BATCH_05_C1_COMPLETION.md) / [Migration Report](../delivery/DEPENDENCY_MIGRATION_REPORT.md) | **BLOCKED BY NETWORK** (offline sandbox `ENOTFOUND registry.npmjs.org`). Root causes confirmed (`next@15.5.31` pins `postcss@8.4.31`); 2 breaking Zod v4 `z.record` sites fixed backward-compatibly; `scripts/maintenance/prepare-dependency-remediation.ps1` delivered. | Owner / Engineering | 2026-12-27 |
| Next 16 / Zod 4 / Vitest 5 / ESLint 16 Isolated Verification & Promotion Script | Batch-05-C1-F3 | Maintenance | [Batch 05-C1-F3 report](../delivery/BATCH_05_C1_F3_COMPLETION.md) / [Manifest](../delivery/FINAL_UPGRADE_MANIFEST.csv) | **ISOLATED CANDIDATE VERIFIED — `406/406` PASS, `0` lint errs/warns, `0` vulns (owner online audit)**. Run `scripts/maintenance/promote-dependency-upgrade.ps1` online to promote safely. | Owner / Engineering | 2026-12-27 |
| `QA-BUG-001`..`QA-BUG-013` | QA-FIX-01 | P1–P3 | [QA-FIX-01 report](../qa-remediation/QA-FIX-01/01_EXECUTIVE_SUMMARY.md) / [Matrix](../qa-remediation/QA-FIX-01/03_DEFECT_RESOLUTION_MATRIX.csv) | **9 resolved & executed/doc, 1 Report-Only CSP (`QA-BUG-001`), 1 external env (`QA-BUG-010`), 2 partially resolved (`QA-BUG-011/012`)** — **`417` unique passing tests** (`286` unit + `74` PG16 + `57` E2E×2); `29/30` failed retests PASS (`1` offline npm prune). | Engineering (AI-assisted) | 2026-12-27 |
| `QA-BUG-014`..`QA-BUG-017` | QA-FIX-02 | P2–P3 | [QA-FIX-02 report](../qa-remediation/QA-FIX-02/22_FINAL_COMPLETION_REPORT.md) / [Matrix](../qa-remediation/QA-FIX-02/17_DEFECT_RESOLUTION_MATRIX.csv) | **3 fixed (`QA-BUG-014` mobile drawer, `015` error `<h1>`, `016` entity literal), 1 open observability (`017`)**; historical webhook `401` & playback `404`/`400` reconciled — **`428` unique passing tests** (`297` unit + `74` PG16 + `2×57` E2E). Real local Auth blocked (no Docker/Supabase CLI). | Engineering (AI-assisted) | 2026-12-27 |

> **Priority Erratum (P1-DOC-01):** `BUG-017` retains its original **P0** priority. Earlier P1-T04 summary tables listed `BUG-017` as `P1`; those historical audit files remain unchanged as audit evidence and this tracker entry records the authoritative priority correction.

### BUG-017 / P1-T01 Detail

- **Report:** [phase-1/P1-T01-payment-settlement.md](phase-1/P1-T01-payment-settlement.md) (updated where P1-T01-C1 superseded second-capture behavior)
- **Defect summary:** `handleRazorpayWebhook` performed separate PostgREST calls for the transaction ledger insert, order status update, and enrollment activation. A failure between calls left a persisted transaction/order state that caused retries to short-circuit as `alreadyProcessed`, leaving paid students without enrollment. Enrollment upsert also downgraded `completed` enrollments to `active`; amount validation was one-sided (`<` only), currency was never checked, and there was no row lock or state-transition guard against late `payment.failed` events.
- **Fix summary:** Added forward migration `supabase/migrations/20261226000001_bug017_atomic_payment_settlement.sql` with a single PostgreSQL transaction RPC (`public.process_razorpay_payment_webhook`) and a `payment_orders` status-transition trigger. Refactored the payments repository/service to invoke the RPC once with strict payload validation, exact amount/currency matching, structured outcome → `ApiError` mapping, and audit only on newly settled captured payments.
- **Migration:** `20261226000001_bug017_atomic_payment_settlement.sql` (additive; not yet applied to staging or production).
- **Local verification (P1-T01 initial, before C1):**
  - `npm run typecheck` — exit 0
  - `npm run lint` — exit 0
  - `npm test` — 27 passed + 1 skipped files; 102 passed + 17 skipped tests (exit 0)
  - `npm run build` — passed (exit 0)
  - DB-backed suite (`payments.settlement.db.test.ts`) on a disposable local PostgreSQL 16 cluster with 8 migrations applied — 17/17 passed (exit 0)
- **Open items (tracked through P1-T01-C1):**
  - [x] Define a reconciliation approach and read-only diagnostic for historical partial-settlement states (delivered under P1-T01-C1; no automatic backfill).
  - [ ] Apply migrations on staging in order (`20261226000001` then `20261226000002`) and run staging webhook smoke tests.
  - [ ] PM review/approval of P1-T01 + P1-T01-C1 reports.
  - [ ] Production migration (manual approval + pre-migration backup per `docs/backup-and-recovery.md`).

### BUG-017 / P1-T01-C1 Detail

- **Report:** [phase-1/P1-T01-C1-final-hardening.md](phase-1/P1-T01-C1-final-hardening.md)
- **Gaps addressed:**
  - A distinct captured payment on an already-`paid` order previously returned `already_processed` with no ledger record, so an accidental double capture could silently disappear.
  - No read-only historical consistency audit existed for pre-fix partial-settlement states.
  - `expired -> paid` and captured-on-`refunded` (`invalid_state`) lacked dedicated DB tests.
  - CI integration of the DB-gated suite was untracked.
- **Fix summary:** Added forward corrective migration `supabase/migrations/20261226000002_bug017_c1_reconciliation_hardening.sql`, which replaces `public.process_razorpay_payment_webhook(...)` (same signature, `SECURITY DEFINER`, `SET search_path = ''`, `service_role`-only grants re-asserted) and adds no tables, columns, or statuses. Genuine duplicate deliveries stay idempotent (`already_processed`). A distinct captured payment on an already-`paid` order is durably recorded as an existing-status `captured` ledger row flagged in `raw_event_summary` (`reconciliationRequired: true`, `reconciliationReason`, `existingCapturedTransactionId`, `amountMatchesOrder`, `currencyMatchesOrder`) and returns `reconciliation_required`; the order remains `paid`, enrollment/learning progress are untouched, and no automatic refund occurs. The service emits `[PAYMENT_RECONCILIATION_REQUIRED]` and writes one `payment.captured.reconciliation_required` audit log; repeated delivery of the reconciliation capture deduplicates to `already_processed`. Captured events on `refunded` orders remain `invalid_state` with no writes. Added read-only historical audit script `tests/db/bug017-reconciliation-audit.sql` (single `WITH ... SELECT`, 10 check codes, UUIDs and payment metadata only, no PII, no DML/DDL, no automatic corrections; legitimate states such as `refunded` orders and legacy summaries without currency metadata excluded).
- **Migration:** `20261226000002_bug017_c1_reconciliation_hardening.sql` (forward-only; depends on `20261226000001`; neither applied to staging or production).
- **Tests:** TC-026..TC-035 added to `src/modules/payments/__tests__/payments.settlement.db.test.ts` (real PostgreSQL); mocked service reconciliation test added (service suite 17 tests). TC-003/004/014 and TC-005 intentionally adjusted for C1 semantics with stronger assertions (documented in the C1 report §8.1); all other existing DB/service/security tests preserved.
- **Local verification (final combined P1-T01 + P1-T01-C1):**
  - `npm run typecheck` — exit 0
  - `npm run lint` — exit 0
  - `npm test` (DB env unset) — 27 passed + 1 skipped files; 103 passed + 27 skipped tests (exit 0)
  - `npm run build` — passed (60/60 static pages generated, exit 0)
  - DB-backed suite (env enabled, run separately) — 27/27 passed (exit 0) on a fresh disposable local PostgreSQL 16.16 cluster with the 7 historical migrations + `20261226000001` + `20261226000002` applied in order, both remediation migrations re-applied idempotently, then the cluster stopped and removed.
  - Audit script validated under `SET default_transaction_read_only = on` against synthetic valid/inconsistent fixtures with unchanged table row counts (TC-035).
- **Not yet verified / open items:**
  - [ ] PM review/approval of P1-T01 + P1-T01-C1 reports and closure decision.
  - [ ] Apply both migrations on staging in order and run staging smoke tests (new capture settles, duplicate replay idempotent, distinct second capture records reconciliation row + warning/audit with unchanged order/enrollment, no auto-refund).
  - [ ] Run the read-only audit script on staging before rollout and retain any historical findings for separately approved manual remediation (no automatic corrections).
  - [ ] Production migrations require separate manual approval and pre-migration backup per `docs/backup-and-recovery.md`.
  - [ ] CI integration of the DB suite and audit script — tracked separately as `P1-T01-CI` below.
- **Staging verification:** pending. **Production migration:** pending. No commit, push, or deploy performed.

### BUG-017 / P1-T01-CI Detail — CI Integration Follow-Up (Open)

- **Task ID:** P1-T01-CI (priority P2; opened during P1-T01-C1, 2026-12-26)
- **Status:** Open. No CI configuration exists in the repository (no `.github/` workflows, `.gitlab-ci.yml`, `.circleci/`, `azure-pipelines.yml`, `bitbucket-pipelines.yml`, `Jenkinsfile`, `.travis.yml`, `vercel.json`, or `netlify.toml`). No CI or remote settings were changed in P1-T01 or P1-T01-C1 (out of scope).
- **Scope:**
  - Provision an ephemeral PostgreSQL 16 service/database whose name contains `test`.
  - Apply `tests/db/bug017-bootstrap.sql` plus all `supabase/migrations/*.sql` in filename order, then re-apply both BUG-017 remediation migrations to verify idempotency.
  - Export `NEXORIUM_TEST_DATABASE_URL` and `NEXORIUM_PSQL_PATH` and run `npx vitest run src/modules/payments/__tests__/payments.settlement.db.test.ts` (or full `npm test` with the env set, avoiding double counting).
  - Validate the read-only audit script against seeded valid fixtures in a read-only session (expect `[]`) and confirm no DML is present.
  - Keep the DB suite skipped locally when `NEXORIUM_TEST_DATABASE_URL` is unset.
- **Acceptance:** CI job fails on any DB test or audit-script regression and passes on the current branch without real credentials, production databases, or real gateway calls.
- **Owner:** Engineering (unassigned).

### BUG-001 / P1-T02 Detail

- **Report:** [phase-1/P1-T02-razorpay-checkout.md](phase-1/P1-T02-razorpay-checkout.md)
- **Defect summary:** Paid course enrollment stopped after order creation without loading/opening Razorpay Standard Checkout, verifying the checkout response server-side, or synchronizing authoritative webhook-driven enrollment status.
- **Fix summary:** Added SSR-safe script loader and `CheckoutController` (`src/modules/payments/lib/razorpay-checkout.ts`), integrated `PaidCourseCheckout.tsx` into `CourseDetailView.tsx`, added authenticated `POST /api/v1/payments/verify` (HMAC-SHA256 verification against server-stored order ID; never activates enrollment) and `GET /api/v1/payments/status` (owner-scoped derived status polling), and enriched `POST /api/v1/payments/orders` with public checkout inputs only (`keyId`, `courseTitle`, `prefill`). Preserved all P1-T01 and P1-T01-C1 atomic webhook settlement, reconciliation, and idempotency mechanisms.
- **Local verification:**
  - `npm run typecheck` — exit 0
  - `npm run lint` — exit 0
  - `npm test` (DB env unset) — 30 passed + 1 skipped files; 159 passed + 27 skipped tests (exit 0)
  - `npm run build` — exit 0 (62/62 static pages)
  - DB-backed suite (`payments.settlement.db.test.ts` on disposable PostgreSQL 16) — 27/27 passed (`DB_TEST_EXIT=0`, 72.77s)
  - Playwright responsive mocked-checkout evidence — 30 mock-*.png screenshots from the React component suite in `docs/remediation/phase-1/evidence/P1-T02/` (360px–1440px, 0 horizontal overflows)
- **Remaining / open items:**
  - [ ] Real Razorpay test-mode hosted checkout & staging webhook verification.
  - [ ] PM review/approval of P1-T02.
  - [ ] BUG-007 DB-level concurrency uniqueness across distinct idempotency keys (`P1-T02-F1`).

### BUG-007 / P1-T02-F1 Detail

- **Report:** [phase-1/P1-T02-F1-order-idempotency.md](phase-1/P1-T02-F1-order-idempotency.md)
- **Migration:** `supabase/migrations/20261226000003_bug007_order_coordination.sql` (additive, forward-only; not applied to staging/production).
- **Fix summary:** Added coordination columns (`receipt`, `gateway_status`, `reservation_expires_at`, `last_error_code`), partial unique index `uq_payment_orders_active_student_course` on `(student_id, course_id) WHERE status = 'created'`, partial unique index `uq_payment_orders_receipt`, and four `SECURITY DEFINER` `service_role`-only RPCs (`reserve_payment_order`, `finalize_payment_order_reservation`, `fail_payment_order_reservation`, `claim_payment_order_recovery`). Updated `RazorpayPaymentGateway` with `AbortSignal.timeout(10_000)`, definite vs. unknown error classification (`GatewayOrderError`), and documented `findOrderByReceipt` (`GET /v1/orders?receipt=...&count=5`).
- **Local verification:**
  - `npm run typecheck` — exit 0
  - `npm run lint` — exit 0 (0 errors, 0 warnings)
  - `npm test` — 31 passed + 2 skipped files; 165 passed + 36 skipped tests (exit 0)
  - DB-backed suite (PostgreSQL 16, 10 migrations + idempotent re-apply) — 36/36 passed (`DB_TEST_EXIT=0`, including 2/5/10/25 concurrency matrix with 1 reserved / 0 duplicate orders / 0 failed queries)
  - `npm run build` — exit 0 (62/62 static pages)
  - `npm run test:e2e` — 10/10 Playwright tests reported `ok` (task stopped after output completed due to Windows `npm run start` pipe handle)
- **Open items:** Pre-migration duplicate check + apply migrations `20261226000001`→`000002`→`000003` on staging, Razorpay test-mode recovery smoke test, and PM review.

### BUG-007 / P1-T02-F1-C1 Detail

- **Report:** [phase-1/P1-T02-F1-C1-final-verification.md](phase-1/P1-T02-F1-C1-final-verification.md)
- **Playwright lifecycle fix:** Replaced Playwright's `webServer` (which hung in `Terminating the WebServer` on Windows in this sandbox) with explicit `tests/e2e/global-setup.ts` and `tests/e2e/global-teardown.ts` (`shell: false`, single test-owned PID). Three consecutive `npm run test:e2e` runs passed 10/10 and exited naturally with `EXIT=0`, `LISTENING_3000=0`, and `PID_FILE=False` (28.50s / 22.67s / 21.43s).
- **Service-level concurrency & recovery:** Added `src/modules/payments/__tests__/payments.order-coordination.e2e-db.test.ts` (real PostgreSQL 16 + actual `createCoursePaymentOrder` + simulated gateway counters): 1 `createOrder` call across 2/5/10/25 concurrent calls, 1 `findOrderByReceipt` recovery call under 5 concurrent retries, unknown state preserved on lookup failure and amount mismatch.
- **Migration preflight:** Added read-only `tests/db/bug007-order-migration-preflight.sql` (compatible with pre-`20261226000003` schema); verified clean (`readyForMigration: true`) and synthetic duplicate fixture (`readyForMigration: false`, `duplicateActiveOpenGroups: 1`).
- **Remaining external items:** `P1-T01-CI`, hosted Razorpay test-mode checkout, actual provider recovery verification, staging migration (`000001` → `000002` → preflight → `000003`), historical payment reconciliation, and production deployment approval.

### BUG-016 / P1-T03 Detail

- **Report:** [phase-1/P1-T03-protected-video-playback.md](phase-1/P1-T03-protected-video-playback.md)
- **Defect summary:** `MuxVideoStreamingProvider` silently fell back to unsigned HLS URLs when signing keys were missing; `getCourseDetailBySlug` inlined protected playback URLs into SSR/syllabus payloads; signing env vars were undocumented; `MyLearningWorkspace` displayed raw stream URLs.
- **Fix summary:** Hardened `MuxVideoStreamingProvider` to fail closed (`503`) for `policy: "signed"` (default) with PEM/base64 RSA key validation and bounded RS256 JWT TTL (`[60, 14400]`s); added `GET /api/v1/courses/[courseId]/lessons/[lessonId]/playback` with strict server-side entitlement checks and `Cache-Control: private, no-store`; added on-demand `LessonVideoPlayer` replacing raw URL text; updated `env.ts` and `.env.example` with server-only `MUX_SIGNING_KEY_ID` / `MUX_SIGNING_PRIVATE_KEY`.
- **Local verification:**
  - `npm run typecheck` — exit 0
  - `npm run lint` — exit 0 (0 errors, 0 warnings)
  - `npm test` — 33 passed + 3 skipped files; 184 passed + 40 skipped tests (exit 0)
  - `npm run build` — exit 0 (62/62 static pages)
  - `npm run test:e2e` — 15/15 passed, natural exit (`E2E_EXIT=0`, 49.04s, `LISTENING_3000=0`) + 20 synthetic responsive screenshots under `docs/remediation/phase-1/evidence/P1-T03/`
- **External verification pending:** Mux Dashboard signed playback policy audit, real staging signed playback check, token expiry rejection check, and remaining BUG-022 player enhancements.

### Status Legend

| Status | Meaning |
| :--- | :--- |
| Open | Not started. |
| In Progress | Implementation underway. |
| Implemented — Local Verification Passed; Pending PM Review / Staging Verification | Code, migration, unit tests, DB-backed tests, and local quality gates pass; staging/production rollout and PM sign-off outstanding. |
| Verified (Staging) | Migration applied and smoke/acceptance verified on staging. |
| Closed | Production verified and accepted by PM. |
| Deferred / Out of Scope | Explicitly excluded or postponed. |

### Explicitly Out of Scope (P1-T01 / P1-T01-C1)

- BUG-001, BUG-016, Razorpay Checkout, frontend changes, unrelated refactors, and dependency installation.
- Automatic refunds or new refund webhook/state-machine features (existing `refunded` status/transition preserved only; second captures require manual reconciliation/refund approval).
- Schema expansion, historical financial-record edits or automatic data backfill.
- Edits to historical migrations or the P1-T01 migration.
- Real Razorpay API calls, real credentials/transactions, production/remote database connections, CI/remote changes, commits, pushes, deployments, or starting P1-T02.
