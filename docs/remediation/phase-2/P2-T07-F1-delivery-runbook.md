# P2-T07-F1 — Notification Outbox Delivery Runbook

**Task:** P2-T07-F1 (Parent: P2-T07)  
**Bug ID:** BUG-032  
**Date:** 2026-12-26  
**Scope:** Operational guide for running, monitoring, and recovering `public.notification_outbox` without assuming a continuously running background worker.

---

## 1. Architecture Summary

Nexorium Ed Tech is a Next.js App Router application designed for serverless/edge-friendly hosting where no permanently running worker daemon is guaranteed.

- **Outbox table:** `public.notification_outbox` (migration `supabase/migrations/20261226000005_bug032_notification_outbox.sql`)
- **Claim RPC:** `public.claim_notification_outbox_batch(p_batch_size integer DEFAULT 20, p_lease_seconds integer DEFAULT 60)` (`SECURITY DEFINER`, `SET search_path = ''`, `service_role` execute-only)
- **Processor:** `processOutboxBatch()` in `src/modules/notifications/services/notification-outbox.service.ts`
- **Access control:** RLS is enabled on `public.notification_outbox` with **no** `anon` or `authenticated` policies. Only `service_role` can read, enqueue, claim, or update outbox rows.

---

## 2. How to Trigger Batch Processing (Serverless / Cron)

C1 exposes GET (scheduled) and POST (manual) at `/api/internal/notifications/process`. Both require the exact Authorization header `Bearer <CRON_SECRET>`. Use a separate high-entropy secret, for example 32 random bytes encoded as hex. The handler accepts 16–256 non-space characters. No URL credentials or recipient parameters. No schedule is enabled.

One tick claims five rows concurrently. The handler has a 30-second maximum and aborts at 25 seconds. Individual database calls have 5-second timeouts, provider calls 8 seconds and leases 60 seconds. No renewal or daemon required. Capacity is five deliveries per minute at the proposed cadence.

After separate approval, pause old consumers, apply migrations in order, verify grants and refresh PostgREST metadata. Configure NEXT_PUBLIC_APP_URL, NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY and CRON_SECRET in an isolated staging project. RESEND_API_KEY and RESEND_FROM_EMAIL or EMAIL_FROM_ADDRESS require separate provider approval. Missing provider configuration consumes email jobs as skipped. Exercise an authenticated POST using synthetic recipients, then repeat to verify no duplicates.

For a Vercel project using Cron Jobs, merge this inactive example into vercel.json only after scheduling approval:

```json
{"crons":[{"path":"/api/internal/notifications/process","schedule":"* * * * *"}]}
```

Use a separate staging project's production-target deployment for Cron, or a separately approved authenticated staging scheduler. Hobby permits daily execution only. Minute cadence needs Pro or Enterprise. See [worker guidance](https://vercel.com/kb/guide/background-workers-on-vercel) and [plan limits](https://vercel.com/changelog/cron-jobs-now-support-100-per-project-on-every-plan).

401 means invalid authorization. 503 means unavailable configuration, storage failure or incomplete processing. Check failed and skipped counts even on 200. Alert on missing ticks, growing oldest-due age, repeated expired leases and OUTCOME_UNKNOWN. Check the ledger for quarantines as they are excluded from claim counts.

Multiple concurrent workers are safe: `claim_notification_outbox_batch` uses `FOR UPDATE SKIP LOCKED` and assigns a fresh `processing_token` UUID per claim. Status updates must match both `id` and `processing_token` so a slow/stale worker cannot overwrite a row reclaimed by another worker.

---

## 3. Delivery Status Lifecycle

| Status | Meaning | Next Action |
| :--- | :--- | :--- |
| `pending` | Newly enqueued, ready once `next_attempt_at <= now()`. | Claimed by next worker tick. |
| `processing` | Claimed by a worker with `locked_until` lease and `processing_token`. | Worker completes dispatch and updates status. Expired pre-send claims can be recovered. DISPATCH_STARTED goes to manual review. |
| `accepted` | Provider returned `sent: true` (with `provider_message_id`) or `in_app` row persisted. | Terminal success (note: provider acceptance != inbox delivery). |
| `skipped` | Intentionally not sent (e.g. `PROVIDER_NOT_CONFIGURED` for `noop-local`, or `RECIPIENT_EMAIL_MISSING`). | Terminal. Replaying the same key is suppressed. **`noop-local` is NEVER marked `accepted`.** |
| `retry_scheduled` | Explicit temporary provider refusal with `attempt_count < max_attempts`. | Re-claimed once `next_attempt_at <= now()`. |
| `failed` | Permanent refusal, invalid job, exhausted budget or OUTCOME_UNKNOWN. | Inspect provider history before separately approved recovery. Never blindly resend. |

---

## 4. Retry Schedule

`computeRetryDelaySeconds(attemptCount)` uses bounded exponential backoff:

| Attempt Number | Delay Before Next Attempt |
| :--- | :--- |
| 1 | `60s` (1 minute) |
| 2 | `300s` (5 minutes) |
| 3 | `900s` (15 minutes) |
| 4 | `3600s` (1 hour) |
| 5 | Terminal on failure or earlier at a lower configured limit. |

---

## 5. Idempotency & Duplicate Prevention

- Key format: `buildOutboxIdempotencyKey(eventType, occurrenceId, recipientUserId, channel)` → `{eventType}:{occurrenceId}:{recipientUserId}:{channel}`.
- Database constraint: `CONSTRAINT uq_notification_outbox_idempotency UNIQUE (idempotency_key)`.
- Enqueuing the same logical event twice for the same recipient and channel is deduplicated at the database layer.

---

## 6. Operational Checks & Lease Recovery

- **Stuck leases:** Only pre-send rows with attempts remaining become eligible for reclaim in `claim_notification_outbox_batch` once `delivery_status = 'processing' AND locked_until <= now()`.
- **Monitoring queries (read-only, authorized database operator):**
  - Count by status: `SELECT delivery_status, count(*) FROM public.notification_outbox GROUP BY delivery_status;`
  - Oldest pending/retry rows: `SELECT id, event_type, attempt_count, next_attempt_at, last_error_code FROM public.notification_outbox WHERE delivery_status IN ('pending', 'retry_scheduled', 'failed') ORDER BY next_attempt_at ASC LIMIT 25;`
  - Skipped because email unconfigured: `SELECT count(*) FROM public.notification_outbox WHERE delivery_status = 'skipped' AND last_error_code = 'PROVIDER_NOT_CONFIGURED';`
- **Secret handling:** Never log `RESEND_API_KEY`, full recipient email lists, or private payloads in operational alerts.

---

## 7. Retention & Cleanup Guidance

No automatic deletion job is installed. Recommended policy once production volume grows:
- Retain `accepted` and `skipped` rows for 90 days for audit/troubleshooting, then review archival options. Preserve keys throughout the replay horizon. Deletion requires approval.
- Retain `failed` rows until manually triaged and resolved.

---

## 8. Migration Order & Prerequisites

Apply `20261226000005_bug032_notification_outbox.sql` **after** migrations `000001`–`000004` and the 7 original migrations (total: 12 migrations). It is forward-only and additive; it depends on `public.profiles(id)` and `public.set_updated_at()`.

Apply 20261226000006_bug032_notification_worker.sql next. Pause old workers and reconcile legacy in-flight sends first. Rolling back to the old claim function with reserved sends risks duplicates. Disable scheduling, preserve the queue and use a reviewed forward repair.

## 9. One local invocation

Use a disposable PG16 cluster, tests/db/bug017-bootstrap.sql and all 13 migrations in sequence. Set NEXORIUM_TEST_DATABASE_URL to a dedicated loopback URL matching postgresql://postgres@127.0.0.1:PORT/NAME_test and NEXORIUM_PSQL_PATH to psql. Never point this at a shared database. Run `npm run notifications:process`. The Supabase JS client uses a local psql transport and an unconditional noop-local provider. In-app rows are written in the test DB, email jobs become skipped, and the process exits. Exit 1 indicates setup failure, failed jobs or unconfirmed persistence. Empty queues succeed.

Use a separate empty migrated database for the worker suite. Set NEXORIUM_ISOLATED_OUTBOX=1 and run `npx vitest run notification-worker.db.test.ts --testTimeout=30000`. The fixture grants simulated authenticated access for RLS tests. Leave this flag unset for ordinary runs. To test upgrade, apply only the first twelve migrations and run psql with `-f tests/db/bug032-upgrade.sql` against another fresh loopback test database. The script applies migration 13 itself.
