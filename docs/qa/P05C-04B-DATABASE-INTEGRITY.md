# P05C-04B — Account Lifecycle Database Foundation, Audit Integrity & Certificate Preservation

**Date:** `2026-12-28`
**Branch:** `staging/nexorium-v1`
**Migration:** [20261228000001_phase04b_account_integrity.sql](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/supabase/migrations/20261228000001_phase04b_account_integrity.sql)
**Verdict:** **`FIXED AND VERIFIED`**

---

## 1. Executive Summary

Building on the approved business policy from `P05C-04A`, this phase implements the **forward-only database integrity foundation** without altering historical migrations, audit triggers, RLS policies, grants, or application workflows:

1. **`public.audit_logs.actor_id`:** Replaced contradictory `ON DELETE SET NULL` with **`ON DELETE RESTRICT`**. `trg_audit_logs_immutable` remains 100% enabled (`tgenabled = 'O'`). Unintended profile deletion attempts now fail cleanly with `SQLSTATE 23503` instead of triggering `P0001` on an internal `SET NULL` update.
2. **`public.certificates.student_id`:** Replaced destructive `ON DELETE CASCADE` with **`ON DELETE RESTRICT`**. Issued and revoked verifiable certificates can no longer be silently destroyed through account or profile deletion.
3. **Indirect & Financial Protections Preserved:** Existing `ON DELETE RESTRICT` constraints on `certificates.enrollment_id`, `courses.instructor_id`, `assignments.created_by`, `projects.created_by`, `payment_orders.course_id`, and `payment_transactions.order_id` remain intact.

---

## 2. Before & After Foreign-Key Matrix

| Constraint | Table.Column | Before (`001`–`020`) | After (`20261228000001`) | Delete Effect |
|---|---|---|---|---|
| `audit_logs_actor_id_fkey` | `public.audit_logs.actor_id` | `ON DELETE SET NULL` *(conflicted with trigger → `P0001`)* | **`ON DELETE RESTRICT`** | Blocks deletion cleanly (`23503`); trigger remains enabled |
| `certificates_student_id_fkey` | `public.certificates.student_id` | `ON DELETE CASCADE` *(silent certificate loss)* | **`ON DELETE RESTRICT`** | Blocks deletion cleanly (`23503`); preserves certificates |
| `certificates_enrollment_id_fkey` | `public.certificates.enrollment_id` | `ON DELETE RESTRICT` | `ON DELETE RESTRICT` *(unchanged)* | Blocks indirect enrollment cascade |
| `payment_transactions_order_id_fkey` | `public.payment_transactions.order_id` | `ON DELETE RESTRICT` | `ON DELETE RESTRICT` *(unchanged)* | Blocks payment history deletion |
| `courses_instructor_id_fkey` | `public.courses.instructor_id` | `ON DELETE RESTRICT` | `ON DELETE RESTRICT` *(unchanged)* | Preserves course ownership |
| `assignments_created_by_fkey` | `public.assignments.created_by` | `ON DELETE RESTRICT` | `ON DELETE RESTRICT` *(unchanged)* | Preserves assignment ownership |
| `projects_created_by_fkey` | `public.projects.created_by` | `ON DELETE RESTRICT` | `ON DELETE RESTRICT` *(unchanged)* | Preserves project ownership |

```mermaid
flowchart TD
  AU["auth.users (DELETE)"] -->|"ON DELETE CASCADE"| PR["public.profiles (DELETE)"]
  PR -->|"ON DELETE RESTRICT (23503)"| AL["public.audit_logs.actor_id"]
  AL -->|"BEFORE UPDATE OR DELETE"| TRG["trg_audit_logs_immutable (enabled 'O')"]
  PR -->|"ON DELETE RESTRICT (23503)"| CERT["public.certificates.student_id"]
  EN["public.enrollments"] -->|"ON DELETE RESTRICT (23503)"| CERT
  PR -->|"ON DELETE RESTRICT (23503)"| OWN["courses / assignments / projects"]
  PO["payment_orders"] -->|"ON DELETE RESTRICT (23503)"| PT["payment_transactions"]
```

---

## 3. Public Certificate Verification Dependency (For `P05C-04E`)

`public.verify_certificate_public(p_verification_code text)` (defined in `20261203000005_phase5_payments_certificates.sql`) executes an inner join:

```sql
FROM public.certificates cert
JOIN public.courses c ON c.id = cert.course_id
JOIN public.profiles p ON p.id = cert.student_id
```

- It reads mutable **`p.full_name AS student_name`**.
- Keeping the pseudonymous `public.profiles` row intact ensures verification continues returning valid results after future anonymization (e.g., `full_name` scrubbed to `"Deleted User"` or a consented label in `P05C-04E`).

---

## 4. Fresh Install & Upgrade Measurements (Disposable PostgreSQL 17)

Executed in throwaway `--rm` containers (`public.ecr.aws/supabase/postgres:17.12.0.012`), zero shared databases touched:
- **Fresh Install (all 21 migrations):** **PASS** in **`8,339 ms`**
- **Upgrade Install (20 migrations + synthetic seed → `20261228000001`):** **PASS** in **`262 ms`**
- **Supporting indexes:** `idx_audit_logs_actor_id` and `idx_certificates_student_id` verified present (no-op `CREATE INDEX IF NOT EXISTS`).
- **Transaction safety:** Wrapped in `BEGIN; ... COMMIT;`.

---

## 5. Complete 35-Case Integrity Test Matrix

All **35/35** cases passed against the upgraded disposable PostgreSQL 17 container (`2026-12-28T10:29:34.525Z`):

| # | Case | Expected | Actual | SQLSTATE | Pass |
|---:|---|---|---|---|---|
| 01 | Fresh migration installation (21/21) | `PASS` | `PASS` | `00000` | ✅ |
| 02 | Upgrade from existing 20 migrations | `PASS` | `PASS` | `00000` | ✅ |
| 03 | Existing user UUID preservation | `8` | `8` | `00000` | ✅ |
| 04 | Existing student profile preservation | `1` | `1` | `00000` | ✅ |
| 05 | Existing audit actor preservation | `2` | `2` | `00000` | ✅ |
| 06 | Existing audit record preservation | `3` | `3` | `00000` | ✅ |
| 07 | New audit record creation | `ALLOWED` | `ALLOWED` | `00000` | ✅ |
| 08 | Audit record update rejection | `BLOCKED (P0001)` | `BLOCKED` | `P0001` | ✅ |
| 09 | Audit record deletion rejection | `BLOCKED (P0001)` | `BLOCKED` | `P0001` | ✅ |
| 10 | Account with audit history protected | `BLOCKED (23503)` | `BLOCKED (audit_logs_actor_id_fkey)` | `23503` | ✅ |
| 11 | Account with multiple audit events intact | `2` | `2` | `00000` | ✅ |
| 12 | Student with issued certificate protected | `BLOCKED (23503)` | `BLOCKED (certificates_student_id_fkey)` | `23503` | ✅ |
| 13 | Student with multiple certificates preserved | `2` | `2` | `00000` | ✅ |
| 14 | Enrollment with issued certificate protected | `BLOCKED (23503)` | `BLOCKED (certificates_enrollment_id_fkey)` | `23503` | ✅ |
| 15 | Course with issued certificates protected | `BLOCKED (23503)` | `BLOCKED (payment_orders_course_id_fkey)` | `23503` | ✅ |
| 16 | Student with revoked certificate protected | `BLOCKED (23503)` | `BLOCKED (certificates_student_id_fkey)` | `23503` | ✅ |
| 17 | Student with certificate & no audit protected | `BLOCKED (23503)` | `BLOCKED` | `23503` | ✅ |
| 18 | Student with certificate & no payment protected | `BLOCKED (23503)` | `BLOCKED` | `23503` | ✅ |
| 19 | Existing certificate verification code lookup | `NX-2026-CERT1\|issued\|Syn Certified` | `NX-2026-CERT1\|issued\|Syn Certified` | `00000` | ✅ |
| 20 | Certificate issuance details preserved | `2` | `2` | `00000` | ✅ |
| 21 | Student with payment transaction history protected | `BLOCKED (23503)` | `BLOCKED (payment_transactions_order_id_fkey)` | `23503` | ✅ |
| 22 | Instructor with assigned courses protected | `BLOCKED (23503)` | `BLOCKED (courses_instructor_id_fkey)` | `23503` | ✅ |
| 23 | Project creator with existing projects protected | `BLOCKED (23503)` | `BLOCKED (projects_created_by_fkey)` | `23503` | ✅ |
| 24 | Administrator with audit records protected | `BLOCKED (23503)` | `BLOCKED (audit_logs_actor_id_fkey)` | `23503` | ✅ |
| 25 | Account suspension works | `suspended\|false` | `suspended\|false` | `00000` | ✅ |
| 26 | Account reactivation works | `active\|true` | `active\|true` | `00000` | ✅ |
| 27 | Profile update without historical data loss | `2` | `2` | `00000` | ✅ |
| 28 | Existing RLS enabled on core tables | `3` | `3` | `00000` | ✅ |
| 29 | Existing role assignment preserved | `1` | `1` | `00000` | ✅ |
| 30 | Transaction rollback leaves audited user intact | `1` | `1` | `00000` | ✅ |
| 31 | Student-to-certificate FK is `ON DELETE RESTRICT` | `true` | `true` | `00000` | ✅ |
| 32 | Indirect enrollment cascade blocked | `BLOCKED (23503)` | `BLOCKED` | `23503` | ✅ |
| 33 | Account without dependent records deletable | `ALLOWED` | `ALLOWED` | `00000` | ✅ |
| 34 | Audit trigger remains enabled (`O`) | `O` | `O` | `00000` | ✅ |
| 35 | Public certificate verification RPC reflects profile name | `issued\|Updated Name` | `issued\|Updated Name` | `00000` | ✅ |

---

## 6. Automated Regression Results (`2026-12-28`)

### A. Fresh Disposable PostgreSQL 17 DB-Backed Vitest Suites (21/21 Migrations Applied)

Executed against 3 isolated disposable databases (`nexorium_ci_test`, `nexorium_events_test`, `nexorium_worker_test`) inside throwaway `--rm` PostgreSQL 17 containers (`public.ecr.aws/supabase/postgres:17.12.0.012`), zero `Nexorium-Phase05B` / `Nexorium-QA` / Cloud access:

| Group | Database | Suites | Tests | Duration | Result |
|---|---|---|---:|---:|---|
| **Group A (Existing 8 DB files)** | `nexorium_ci_test` | `payments.settlement`, `payments.order-coordination`, `payments.order-coordination.e2e-db`, `assessments`, `courses`, `lesson-progress`, `notification-outbox`, `college-approval` | **`49 / 49`** | `38.32s` | **PASS (0 skipped)** |
| **Group B (Business events)** | `nexorium_events_test` (`NEXORIUM_EVENT_INTEGRATION=1`) | `business-events.db.test.ts` | **`5 / 5`** | `2.69s` | **PASS (0 skipped)** |
| **Group C (Isolated worker)** | `nexorium_worker_test` (`NEXORIUM_ISOLATED_OUTBOX=1`) | `notification-worker.db.test.ts` | **`20 / 20`** | `13.47s` | **PASS (0 skipped)** |
| **New Permanent Integrity Test** | `nexorium_ci_test` | [p05c04b-account-integrity.db.test.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/tests/regression/p05c04b-account-integrity.db.test.ts) | **`3 / 3`** | `1.41s` | **PASS (0 skipped)** |
| **Total DB-Backed Tests** | — | **11 DB test files** | **`77 / 77`** | — | **100% PASS (0 skipped)** |

*(Zero existing assertions weakened; zero production constraints modified. In the initial run of the new test file, error text assertions matched `LOCAL_SQL_FAILED` because `tests/db/notification-postgres.ts` redacts stderr; updated the new test to return exact `SQLSTATE` + constraint name via temp table, and it passed `3/3` in `1.41s`.)*

### B. Full Repository Checks

- `npm run typecheck`: **Exit 0**
- `npm run lint`: **Exit 0**
- `npm run fixtures:hls:verify`: **Exit 0**
- `npm test` (non-DB unit tests): **Exit 0** — **`422 passed`**
- `npm run build`: **Exit 0** — **`62/62`** static pages, `ƒ Proxy (Middleware)`
- `npm run test:e2e -- --workers=2`: **Exit 0** — **`58 passed (1.4m)`**

---

## 7. Rollback Strategy

Do **not** roll back `certificates_student_id_fkey` to `ON DELETE CASCADE` (would re-introduce silent certificate loss). If a rollback of `audit_logs_actor_id_fkey` is ever explicitly required in an emergency, restore the original constraint only after confirming zero business risk—keeping `trg_audit_logs_immutable` enabled at all times.

---

## 8. Future Lifecycle Compatibility (`P05C-04C` – `P05C-04E`)

- **Pseudonymous retained identity:** Retaining the `public.profiles` row (with `account_status` / future `deactivated_at` & `deleted_at`) preserves all `audit_logs.actor_id`, `certificates.student_id`, and `payment_orders.student_id` references cleanly.
- **Email reuse:** Once approved deletion completes, releasing/scrubbing `auth.users.email` allows a new account to register with a brand-new UUID without reassigning historical records to the new user.
- **Remaining risks:** Session revocation on suspend/deactivate and privacy-safe `verify_certificate_public` anonymization remain scoped for `P05C-04C` / `P05C-04E`.
