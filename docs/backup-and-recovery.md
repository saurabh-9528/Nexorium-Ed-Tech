# Backup, Disaster Recovery & Incident Response — Nexorium Ed Tech

## 1. Recovery Objectives

| Metric | Target | Notes |
| :--- | :--- | :--- |
| **RPO (Recovery Point Objective)** | `<= 15 minutes` (Production) | Point-in-Time Recovery (PITR) via Supabase WAL archiving |
| **RTO (Recovery Time Objective)** | `<= 2 hours` (Production) | Database restore + Vercel instant rollback |

---

## 2. Database Backup Strategy (PostgreSQL / Supabase)

1. **Automated Daily Snapshots:** Full logical/physical snapshots retained for 30 days on Supabase Pro/Team tier.
2. **Point-in-Time Recovery (PITR):** Continuous Write-Ahead Log (WAL) shipping enabled in production to allow second-level restoration prior to accidental data corruption or bad migrations.
3. **Pre-Migration Snapshots:** Before applying any destructive or schema-altering migration to production, an explicit on-demand backup checkpoint must be verified.
4. **Quarterly Restore Drills:** Every quarter, a production snapshot is restored into an isolated staging project to verify schema integrity, RLS policies, and `audit_logs` continuity.

---

## 3. Storage & Object Recovery

- Private Supabase Storage buckets (`id-proofs`, `submissions`, `resumes`) rely on underlying S3-compatible object durability.
- Object paths are stored in PostgreSQL (`student_profiles.id_proof_storage_path`, `submissions.file_storage_path`, `applications.resume_storage_path`). Orphaned objects are cleaned only via scheduled, audited retention jobs—never deleted synchronously during user-facing errors.

---

## 4. Application & Migration Rollback

- **Application Code:** Vercel retains immutable deployment builds. Instant rollback to the previous production deployment is a single click / CLI command (`vercel rollback`).
- **Database Migrations:** Forward-only migrations are preferred in production. Every migration must be backward-compatible with the currently running application version during zero-downtime rollouts (expand-and-contract pattern).

---

## 5. Security Incident & Breach Playbook

1. **Contain:** Revoke compromised credentials (`SUPABASE_SERVICE_ROLE_KEY`, Razorpay/Resend/Mux/Upstash keys), suspend affected accounts via `profiles.is_active = false`, and invalidate active Supabase sessions.
2. **Assess:** Query immutable `audit_logs` and Sentry/Vercel logs to determine blast radius and affected `user_id` / `college_id` tenants.
3. **Notify:** Follow Indian DPDP Act (Digital Personal Data Protection Act) breach notification timelines and inform affected institutional partners (`college_admin`) if tenant data was impacted.
4. **Remediate:** Patch root cause, add regression tests in `src/modules/<domain>/__tests__/`, and document post-mortem.
