# P05C-04A — Audit Log Immutability & Account Deletion Conflict Investigation

**Date:** `2026-12-28`
**Phase:** Investigation & Architecture Review Only *(zero production code or migration changes)*
**Branch:** `staging/nexorium-v1`
**Baseline:** 20 migrations · 422 non-DB unit tests · 58 Playwright E2E tests · 74 DB-backed Vitest suites *(see §19)*
**Verdict:** **`MULTIPLE ACCOUNT LIFECYCLE CONFLICTS`**

---

## 1. Executive Summary

Deleting an `auth.users` record that has any entry in `public.audit_logs` fails atomically with `SQLSTATE P0001: audit_logs is append-only and cannot be modified or deleted.` because of a direct conflict between:
1. `public.profiles.id REFERENCES auth.users(id) ON DELETE CASCADE`
2. `public.audit_logs.actor_id REFERENCES public.profiles(id) ON DELETE SET NULL`
3. Trigger `trg_audit_logs_immutable` (`BEFORE UPDATE OR DELETE ON public.audit_logs`)

The investigation also uncovered **additional lifecycle conflicts beyond `audit_logs`**:
- Three direct `ON DELETE RESTRICT` FKs (`courses.instructor_id`, `assignments.created_by`, `projects.created_by`) and one chained `ON DELETE RESTRICT` FK (`payment_transactions.order_id → payment_orders.id`).
- A **silent destructive cascade**: `certificates.student_id` uses `ON DELETE CASCADE` (proved in Scenario #9 — deleting a student without audit logs **silently destroyed their issued verifiable certificate**).
- A **session revocation gap** on account suspension (`adminUpdateUserStatus` updates `profiles.account_status` / `is_active` without revoking active Supabase Auth refresh tokens).
- **Zero hard-deletion or soft-deletion implementation** anywhere in `src/` (`0` occurrences of `deleteUser`, `deleted_at`, or `deactivated_at`).

---

## 2. Confirmed Root Cause

When `DELETE FROM auth.users WHERE id = $1` runs:
1. PostgreSQL cascades deletion to `public.profiles` (`ON DELETE CASCADE`).
2. Deleting `public.profiles` invokes the FK action `ON DELETE SET NULL` on `public.audit_logs.actor_id`, issuing an internal `UPDATE public.audit_logs SET actor_id = NULL WHERE actor_id = $1`.
3. `trg_audit_logs_immutable` (`BEFORE UPDATE OR DELETE`) unconditionally executes `prevent_audit_log_mutation()`, raising `SQLSTATE P0001`.
4. PostgreSQL rolls back the entire transaction; `auth.users`, `public.profiles`, and `public.audit_logs` all remain intact.

```mermaid
flowchart TD
  AU["auth.users (DELETE)"] -->|"ON DELETE CASCADE"| PR["public.profiles (DELETE)"]
  PR -->|"ON DELETE SET NULL (internal UPDATE)"| AL["public.audit_logs.actor_id"]
  AL -->|"BEFORE UPDATE OR DELETE"| TRG["trg_audit_logs_immutable -> SQLSTATE P0001 ROLLBACK"]
  PR -->|"ON DELETE RESTRICT"| C["courses.instructor_id / assignments.created_by / projects.created_by"]
  PR -->|"ON DELETE CASCADE"| PO["payment_orders.student_id"]
  PO -->|"ON DELETE RESTRICT (chained)"| PT["payment_transactions.order_id -> SQLSTATE 23503 ROLLBACK"]
  PR -->|"ON DELETE CASCADE"| CERT["certificates.student_id (SILENT DELETE if no blockers)"]
```

---

## 3. Complete Foreign-Key Dependency Matrix (All 20 Migrations)

| Migration | Table.Column | References | On Delete | Account Deletion Effect |
|---|---|---|---|---|
| `001` | `profiles.id` | `auth.users(id)` | **`CASCADE`** | Deletes profile row |
| `001` | `user_roles.user_id` | `profiles(id)` | **`CASCADE`** | Deletes role assignments |
| `001` | `user_roles.assigned_by` | `profiles(id)` | **`SET NULL`** | Preserves role history, nulls assigner |
| `001` | `audit_logs.actor_id` | `profiles(id)` | **`SET NULL`** | **Conflicts with `trg_audit_logs_immutable` (`P0001`)** |
| `001` | `college_addition_requests.requested_by` | `profiles(id)` | **`CASCADE`** | Deletes request |
| `001` | `college_addition_requests.reviewed_by` | `profiles(id)` | **`SET NULL`** | Preserves request, nulls reviewer |
| `001` | `student_profiles.user_id` | `profiles(id)` | **`CASCADE`** | Deletes academic/verification profile |
| `001` | `student_profiles.verified_by` | `profiles(id)` | **`SET NULL`** | Preserves student record, nulls verifier |
| `001` | `college_approved_students.claimed_by_user_id` | `profiles(id)` | **`SET NULL`** | Releases claimed whitelist row |
| `004` | `courses.instructor_id` | `profiles(id)` | **`RESTRICT`** | **Blocks deletion (`23503`)** |
| `004` | `enrollments.student_id` | `profiles(id)` | **`CASCADE`** | Deletes enrollments |
| `004` | `assignments.created_by` | `profiles(id)` | **`RESTRICT`** | **Blocks deletion (`23503`)** |
| `004` | `submissions.student_id` | `profiles(id)` | **`CASCADE`** | Deletes submissions |
| `004` | `submissions.graded_by` | `profiles(id)` | **`SET NULL`** | Preserves submission, nulls grader |
| `005` | `payment_orders.student_id` | `profiles(id)` | **`CASCADE`** | Deletes orders *(blocked if tx exists)* |
| `005` | `payment_transactions.order_id` *(chained)* | `payment_orders(id)` | **`RESTRICT`** | **Blocks deletion if captured/failed/refunded tx exists (`23503`)** |
| `005` | `certificates.student_id` | `profiles(id)` | **`CASCADE`** | **Silently deletes issued verifiable certificate** |
| `005` | `certificates.enrollment_id` *(chained)* | `enrollments(id)` | **`RESTRICT`** | Safe only if checked before `certificates` cascade |
| `006` | `projects.mentor_id` | `profiles(id)` | **`SET NULL`** | Preserves project, nulls mentor |
| `006` | `projects.created_by` | `profiles(id)` | **`RESTRICT`** | **Blocks deletion (`23503`)** |
| `006` | `project_members.student_id` | `profiles(id)` | **`CASCADE`** | Deletes membership |
| `006` | `project_milestones.reviewed_by` | `profiles(id)` | **`SET NULL`** | Preserves milestone, nulls reviewer |
| `006` | `opportunities.partner_id` | `profiles(id)` | **`CASCADE`** | Deletes partner opportunities |
| `006` | `opportunity_applications.student_id` | `profiles(id)` | **`CASCADE`** | Deletes applications |
| `007` | `community_posts.author_id` | `profiles(id)` | **`CASCADE`** | Deletes posts |
| `007` | `community_replies.author_id` | `profiles(id)` | **`CASCADE`** | Deletes replies |
| `007` | `notifications.recipient_id` | `profiles(id)` | **`CASCADE`** | Deletes notifications |
| `20261226000005` | `notification_outbox.recipient_user_id` | `profiles(id)` | **`CASCADE`** | Deletes outbox rows |

*No foreign keys in `20261227000006_phase04_aishe_import_history.sql` reference user tables.*

---

## 4. Trigger Inventory (Relevant to Account Lifecycle & Audit)

| Trigger | Table | Event | Function | Purpose |
|---|---|---|---|---|
| `trg_audit_logs_immutable` | `public.audit_logs` | `BEFORE UPDATE OR DELETE` | `prevent_audit_log_mutation()` | Enforces strict append-only audit trail (`SQLSTATE P0001`) |
| `trg_profiles_sync_is_active` | `public.profiles` | `BEFORE INSERT OR UPDATE` | Syncs `is_active` with `account_status` | Sets `is_active = false` when `account_status = 'suspended'` |
| `on_auth_user_created` | `auth.users` | `AFTER INSERT` | Creates `profiles` + default role | Account bootstrap |
| `on_auth_user_email_confirmed` | `auth.users` | `AFTER UPDATE` | Marks profile active | Email verification sync |
| `trg_protect_student_verification` | `public.student_profiles` | `BEFORE UPDATE` | Guards verification columns | Prevents student self-verification |
| `trg_payment_orders_status_transition` | `public.payment_orders` | `BEFORE UPDATE` | Guards order state machine | Prevents illegal payment transitions |

---

## 5. Application Account Lifecycle Inventory

- **Hard deletion:** Not implemented (`0` calls to `auth.admin.deleteUser` in `src/`).
- **Soft deletion:** Not implemented (`0` `deleted_at` / `deactivated_at` columns).
- **Suspension / Reactivation:** Implemented via `adminUpdateUserStatus` (`src/modules/users/services/users.service.ts`) setting `account_status = 'suspended'` or `'active'`:
  - `loginUser` rejects suspended accounts with `403 FORBIDDEN` and signs them out.
  - `requireAuth` (`src/modules/auth/services/auth-guard.service.ts`) rejects suspended accounts with `403 FORBIDDEN` on every protected API call.
  - **Gap:** `adminUpdateUserStatus` does not revoke existing Supabase Auth refresh tokens / sessions; `src/proxy.ts` only checks `supabase.auth.getUser()`, not `profiles.account_status`.

---

## 6. Isolated Disposable Reproduction Results (PostgreSQL 17)

Executed in throwaway container `nexorium-p05c04a-repro` (`public.ecr.aws/supabase/postgres:17.12.0.012`, `--rm`, removed cleanly after execution). Zero Phase05B or Nexorium-QA accounts touched.

*(Note: 17/20 migrations applied cleanly; `003`, `004`, and `006` stopped only on `storage.foldername(text)` policies because vanilla Postgres lacks the Supabase Storage API helper function. All tables, FKs, and triggers were present and tested.)*

| # | Scenario | Actual Outcome | SQLSTATE | User Exists After? | Key Finding |
|---:|---|---|---:|---|---|
| 1 | Account without audit history | `DELETED` | `00000` | `false` | Clean cascade delete |
| 2 | Account with single audit event | **`BLOCKED`** | **`P0001`** | `true` | `trg_audit_logs_immutable` blocked `SET NULL` update |
| 3 | Account with multiple audit events | **`BLOCKED`** | **`P0001`** | `true` | All 3 audit rows preserved |
| 4 | Student with academic profile (no audit) | `DELETED` | `00000` | `false` | `student_profiles` cascaded |
| 5 | Student with verification record + audit | **`BLOCKED`** | **`P0001`** | `true` | Audit trigger blocked delete |
| 6 | Instructor owning course (no audit) | **`BLOCKED`** | **`23503`** | `true` | `courses_instructor_id_fkey` (`RESTRICT`) |
| 7 | Student with enrollment (no audit) | `DELETED` | `00000` | `false` | `enrollments` cascaded |
| 8 | Student with `payment_orders` + `payment_transactions` (no audit) | **`BLOCKED`** | **`23503`** | `true` | `payment_transactions_order_id_fkey` (`RESTRICT`) |
| 9 | Student with enrollment + issued certificate (no audit) | **`DELETED`** | `00000` | `false` | **Issued verifiable certificate silently deleted** |
| 10 | Account with notification history (no audit) | `DELETED` | `00000` | `false` | `notifications` cascaded |
| 11 | Creator owning project (no audit) | **`BLOCKED`** | **`23503`** | `true` | `projects_created_by_fkey` (`RESTRICT`) |
| 12 | Creator owning assignment (no audit) | **`BLOCKED`** | **`23503`** | `true` | `assignments_created_by_fkey` (`RESTRICT`) |
| 13 | College admin with audit | **`BLOCKED`** | **`P0001`** | `true` | Audit trigger blocked delete |
| 14 | Platform admin with audit | **`BLOCKED`** | **`P0001`** | `true` | Audit trigger blocked delete |
| 15 | Suspension & reactivation | `SUSPENDED=(suspended\|is_active=false) → REACTIVATED=(active\|is_active=true)` | `00000` | `true` | `trg_profiles_sync_is_active` verified |

---

## 7. Audit Immutability & PII Assessment

- Existing `audit_logs` rows remain strictly immutable (append-only enforced at DB trigger level).
- `audit_logs` stores `actor_id` (UUID), `actor_role`, `action`, `target_type`, `target_id`, `metadata` (JSONB — generally non-PII status/size/mime fields, though `reason` text is free-form), `ip_address` (`inet`), and `user_agent`.
- Because `ip_address` and `user_agent` can constitute personal data under privacy laws (e.g., DPDP/GDPR), retention and anonymization policy decisions are required (§15).

---

## 8–12. Cross-Module Impact Summary

- **Students:** Hard deletion is blocked by audit history or payment transactions, yet would **silently destroy issued certificates** if unblocked.
- **Administrators / Instructors:** Blocked by `audit_logs`, `courses.instructor_id`, `assignments.created_by`, and `projects.created_by`.
- **Payments:** `payment_transactions` prevents deletion of settled orders (`RESTRICT`), while unpaid orders (`payment_orders` without tx) cascade-delete.
- **Storage:** Deleting DB rows does **not** automatically remove objects from private bucket `student-verification-docs` — orphaned files require explicit Storage cleanup.
- **Sessions:** Suspending a user does not currently revoke existing Supabase Auth refresh tokens; add session revocation when implementing deactivation.

---

## 13. Architecture Alternatives Comparison

| Option | Audit Integrity | Payments & Certs | Privacy / Erasure | Migration Risk | Maintainability |
|---|---|---|---|---|---|
| **A. Deactivation Workflow (no hard delete)** | Highest (untouched) | Preserved | Weak for full erasure requests | Very low | High |
| **B. Soft Delete (`deleted_at`, `deactivated_at`, `status`)** | Highest | Preserved | Partial (PII remains unless scrubbed) | Low–Medium | High |
| **C. Dedicated Immutable Audit Principal Table** | Highest | Preserved | Strong | High | Medium |
| **D. Decouple `audit_logs.actor_id` FK (immutable UUID, no `ON DELETE SET NULL`)** | Highest | Preserved (if combined with `RESTRICT` on certs) | Strong (with anonymization) | Low | High |
| **E. Controlled Anonymization + Retention Workflow** | Highest | Preserved (anonymized subject) | Strongest legal compliance | Medium | High |
| **F. Disposable Fixture Strategy for Automated Tests** | Highest (prod untouched) | N/A | N/A | None | High |

*(Disabling `trg_audit_logs_immutable` or deleting `audit_logs` is explicitly rejected.)*

---

## 14. Recommended Architecture

Combine **Option A/B + Option D + Option E + Option F**:
1. **Production default = Deactivation / Soft-Delete + Anonymization (Options B & E):** Add lifecycle fields (`deactivated_at`, `deleted_at`) rather than hard-deleting accounts; revoke Supabase Auth sessions on suspend/deactivate; scrub PII in `profiles` / `student_profiles` and delete private Storage ID proofs only under an approved erasure workflow.
2. **Fix the FK conflict cleanly (Option D):** Drop `ON DELETE SET NULL` from `audit_logs.actor_id` so `audit_logs` retains the immutable historical UUID without triggering an `UPDATE` on profile deletion. **Keep `trg_audit_logs_immutable` 100% enabled.**
3. **Protect issued certificates:** Change `certificates.student_id` from `ON DELETE CASCADE` to `ON DELETE RESTRICT` in a forward-only migration so verifiable credentials can never be silently destroyed.
4. **Testing (Option F):** Use disposable local databases/containers (`--rm`) for destructive tests and keep synthetic test fixtures isolated in dedicated test stacks rather than resetting or bypassing audit triggers in shared environments.

---

## 15. Required Business Decisions (Project Owner Input)

1. Can students or admins request permanent account deletion, or only deactivation/anonymization?
2. Should deactivated accounts be recoverable, and within what window?
3. What happens to purchased courses, issued certificates, payment history, and community posts on erasure?
4. When should uploaded verification ID documents be purged from private Storage?
5. Should a deactivated/erased email address be allowed to re-register?
6. What legal retention periods apply to `payment_orders`, `certificates`, and `audit_logs` (`ip_address`, `user_agent`)?

---

## 16–18. Suggested Migration, Rollback & Test Cleanup Strategy

- **Forward migration (after approval):**
  1. `ALTER TABLE public.audit_logs DROP CONSTRAINT audit_logs_actor_id_fkey;` (retain UUID column + index + trigger).
  2. `ALTER TABLE public.certificates DROP CONSTRAINT certificates_student_id_fkey, ADD CONSTRAINT ... ON DELETE RESTRICT;`
  3. Add `deactivated_at timestamptz` / `deleted_at timestamptz` if Option B/E approved.
- **Rollback:** Re-add `audit_logs_actor_id_fkey` and original `certificates_student_id_fkey` (only if no orphaned `actor_id` rows exist).
- **Test cleanup:** Run destructive/integration DB suites inside ephemeral `--rm` Postgres containers; do not modify existing retained synthetic accounts in `Nexorium-Phase05B`.

---

## 19. Fresh Database Regression Results Note

- The **74 existing PostgreSQL-backed Vitest suites** (Groups A: 49, B: 20, C: 5) are gated on dedicated disposable `TEST_DATABASE_URL` / `BUG017` / `BUG032` databases and were **not** executed against `Nexorium-Phase05B` to preserve its strict non-destructive rule.
- The **15 isolated reproduction scenarios** above were executed freshly on a disposable PostgreSQL 17 container (`nexorium-p05c04a-repro`), which was stopped and auto-removed (`--rm`) immediately afterward. Sanitized output stored outside the repo at `C:\Users\karti\.gemini\antigravity\brain\223d4fef-63d3-4939-9541-b8f7d88127a4\scratch\p05c04a-repro-results.json`.

---

## 20. Remaining Risks

- If an admin later adds a hard-delete endpoint without fixing `certificates.student_id` (`CASCADE` → `RESTRICT`), issued certificates could be permanently lost for accounts lacking audit/payment rows.
- Suspended users retain valid JWTs until expiry for non-API checks unless Auth session revocation is added to `adminUpdateUserStatus`.

---

## 21. Final Verdict

**`MULTIPLE ACCOUNT LIFECYCLE CONFLICTS`**

Stopped immediately after investigation. No production files, migrations, triggers, or shared databases were modified. Awaiting explicit approval and business policy decisions before implementing any changes.
