# Nexorium Ed Tech — Outstanding Requirements & External Dependencies

**Updated:** 2026-12-29 (Phase 08C — release candidate staging)

---

## 1. External Provider & Infrastructure Verification (Required Before Production)

| ID | Priority | Requirement | Current State |
| :--- | :--- | :--- | :--- |
| `EXT-RZP-1` | P0 | Hosted Razorpay test-mode checkout & webhook delivery on staging | Pending External |
| `EXT-RZP-2` | P1 | Live Razorpay test-mode `GET /v1/orders?receipt=...` recovery check | Pending External |
| `EXT-DB-1` | P0 | Cloud migrations 1–29 applied and owner-verified on Supabase Cloud (latest: `20261229000003_phase07c_search_security_hardening.sql`); `search_colleges_ranked` is `SECURITY INVOKER`, pinned empty `search_path`, `EXECUTE` restricted to `service_role`. Manually verified by project owner — do NOT re-apply. | Verified (cloud) |
| `EXT-DB-2` | P1 | Run `tests/db/bug017-reconciliation-audit.sql` on staging prior to rollout | Pending External |
| `EXT-MUX-1` | P0 | Audit Mux assets for `playback_policies: ["signed"]` and active signing keys | Pending External |
| `EXT-MUX-2` | P0 | Verify real Mux-hosted signed HLS playback & expired-token rejection on staging | Pending External |
| `EXT-PROD-1` | P0 | Separate manual production deployment approval & pre-migration backup | Pending External |
| `EXT-AISHE-1` | P0 | Real AISHE data import / publication of AISHE-derived directory data | Pending — blocked until written DoHE permission is archived (see `docs/compliance/`). Path C (College Not Listed) onboarding remains in use; no real AISHE datasets are imported or published. | Pending External |

> **Deployment status note:** Cloud migration verification is independent of application code deployment.
> Owner-verified migrations 1–29 on Supabase Cloud do **not** mean the latest application code is deployed.
> The application code on `staging/nexorium-v1` is **not yet deployed** to staging or production; deployment of
> the release candidate remains a separate pending step (see `EXT-PROD-1`).

## 2. Environment Configuration Prerequisites

- `TRUSTED_PROXY_PROVIDER`: Set to `vercel`, `cloudflare`, or `reverse_proxy` in staging/production so `extractTrustedRequestMeta` (`BUG-014`) resolves real client IPs safely. Defaults to `none` (fails closed in production).
- `TRUSTED_PROXY_HOPS`: Integer hop count from the right of `X-Forwarded-For` when `TRUSTED_PROXY_PROVIDER=reverse_proxy`.
- `RESEND_API_KEY` and `EMAIL_FROM_ADDRESS`: Required on staging/production to transition email outbox processing from `skipped` (`noop-local`) to real delivery.
- `CRON_SECRET`: Required for `/api/internal/notifications/process` worker endpoint.
- `MUX_SIGNING_KEY_ID` and `MUX_SIGNING_PRIVATE_KEY`: Required for signed HLS playback.
- `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`: Recommended for distributed rate limiting in production.

## 3. Maintenance & CI Items

| ID | Priority | Description | Status |
| :--- | :--- | :--- | :--- |
| `P1-T01-CI` | P2 | Add CI workflow for PostgreSQL 17 test suites & read-only reconciliation audit | Locally Implemented (`.github/workflows/ci.yml`) — Pending first GitHub Actions run |
| `DEP-AUDIT-1` | P1 | Triage 6 reported `npm audit` vulnerabilities (do **not** run `npm audit fix --force`) | External Verification Required (offline sandbox `ENOTFOUND registry.npmjs.org`) |
| `QA-BUG-001` | P1 | Validate Report-Only CSP logs on staging and switch `Content-Security-Policy-Report-Only` to enforced `Content-Security-Policy` | Locally Implemented (Report-Only) — Pending Staging Validation |
| `QA-BUG-011` | P2 | Prune extraneous `@img/sharp-wasm32` & `@emnapi/runtime` via online `npm ci`; `middleware.ts` -> `proxy.ts` completed in BUG-004; `vitest.config.ts` -> `vitest.config.mts` completed in BUG-006 | Partially Completed (Proxy and Vitest ESM config migrated); online `npm ci` prune remains pending |
| `QA-BUG-017` | P3 | Replace silent `.catch(() => ...)` fallbacks on secondary dashboard loaders (`community`, `courses`, `notifications`) with structured logging/error banners | Open (Low Observability Debt) |

## 4. Founder / Product Decisions Pending

1. **`EVT-002` / `EVT-003`**: Confirm whether separate platform account verification approval/rejection events should be merged/retired into student verification (`EVT-005` / `EVT-006`).
2. **`EVT-007`**: Confirm whether to introduce a distinct `resubmission_requested` student verification status or retain the current two-state (`verified` / `rejected`) model.
3. **`EVT-013`**: Confirm whether `course.published` should expand beyond actively enrolled students to prospective/cohort learners.
4. **`EVT-027`**: Confirm whether career application status `selected` should be added separately from `offered`.
5. **`EVT-030`**: Confirm whether an instructor/mentor "assign student to project" workflow is desired or should be marked Not Applicable.
6. **`EVT-031` extensions**: Confirm whether team leave/removal/role-change events should be added beyond `joinProjectTeam`.
7. **Paid Enrollment Email Policy (`EVT-012` + `EVT-015`)**: Confirm whether students should keep receiving both `payment.captured.settled` and `enrollment.activated` emails or consolidate into a single combined email while preserving both internal event records.
