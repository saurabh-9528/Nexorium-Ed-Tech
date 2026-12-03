# Roles, Permissions & Multi-Tenant Isolation — Nexorium Ed Tech

## 1. Role Definitions (7 Canonical Roles)

All roles are stored authoritatively in `public.user_roles` and enforced server-side.

| Role | Scope | Core Responsibilities |
| :--- | :--- | :--- |
| **`super_admin`** | Platform-wide (Unrestricted) | Root governance, assigning/revoking `platform_admin` and `college_admin` roles, inspecting immutable `audit_logs`, emergency account/payment overrides, and system configuration. |
| **`platform_admin`** | Platform-wide (Operational) | Approving/rejecting `college_addition_requests`, verifying students across non-partner/unlisted colleges, moderating community content, managing courses/internships, and viewing platform analytics. Cannot modify `super_admin` roles. |
| **`college_admin`** | Single-Tenant (`college_id`) | Managing their own institution's `college_approved_students` whitelist, reviewing `document_review` student verifications **for their own college only**, and viewing college-scoped student progress and placement analytics. |
| **`instructor`** | Assigned Courses | Authoring and updating assigned `courses`, `course_modules`, `lessons`, and `assignments`; grading `submissions` and issuing feedback for enrolled students. |
| **`mentor`** | Assigned Projects & Internships | Reviewing `project_milestones`, mentoring student teams, and evaluating assigned `internships`. |
| **`student`** | Self-Owned Records | Completing academic onboarding/verification, enrolling in courses, submitting assignments, participating in projects/internships, applying to placements (when `verified`), and posting in community. |
| **`partner`** | Employer / Hiring Organization | Publishing `job_postings`, reviewing `applications` submitted to their own postings, updating applicant pipeline statuses (`shortlisted`, `interviewing`, `offered`, `rejected`), and sponsoring internships. |

---

## 2. Role-Based Access Control (RBAC) Matrix

Legend: **C** = Create, **R** = Read, **U** = Update, **D** = Delete, **Own** = Self/Assigned/Tenant-scoped only, **Pub** = Public/Published only, **—** = Denied.

| Module / Resource | `super_admin` | `platform_admin` | `college_admin` | `instructor` | `mentor` | `student` | `partner` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **User Roles (`user_roles`)** | CRUD | R (non-super) | R (Own college) | — | — | R (Own) | R (Own) |
| **Audit Logs (`audit_logs`)** | R | R (operational) | — | — | — | — | — |
| **Colleges Directory (`colleges`)** | CRUD | CRU | R (Own + Pub) | R (Pub) | R (Pub) | R (Pub) | R (Pub) |
| **Unlisted College Requests** | CRUD | RU (Approve/Reject) | — | — | — | C, R (Own) | — |
| **College Whitelist (`college_approved_students`)** | CRUD | CRUD | CRUD (Own `college_id`) | — | — | — | — |
| **Student Profiles & Verification** | CRUD | RU (Verify/Reject) | R, U-Verify (Own `college_id`) | — | — | C, R, U (Own) | R (Applicants only, minimal) |
| **Courses, Modules & Lessons** | CRUD | CRUD | R (Pub) | CRU (Assigned) | R (Pub) | R (Pub/Enrolled) | R (Pub) |
| **Enrollments** | CRUD | CRU | R (Own college) | R (Own courses) | — | C (via checkout), R (Own) | — |
| **Assignments & Submissions** | CRUD | R | — | CRUD (Own courses) | R (Assigned) | C, R (Own) | — |
| **Projects & Milestones** | CRUD | CRUD | R (Own college) | R | RU (Assigned) | C, R, U (Member) | — |
| **Internships** | CRUD | CRUD | R (Own college) | — | RU (Assigned) | R (Own) | R (Sponsored) |
| **Job Postings (`job_postings`)** | CRUD | CRUD | R (Open) | — | — | R (Open, if `verified`) | CRUD (Own) |
| **Job Applications (`applications`)** | CRUD | R | R (Own college stats) | — | — | C, R, U-Withdraw (Own) | R, U-Status (Own jobs) |
| **Certificates** | CRUD (Issue/Revoke) | CRU (Issue/Revoke) | R (Own college) | — | — | R (Own) | R (Public verify) |
| **Payments (`payment_orders`/`transactions`)** | R, Refund | R | — | — | — | C (Order), R (Own) | — |
| **Community Posts & Replies** | CRUD | CRUD (Moderate) | R, Moderate (Campus) | CRU | CRU | CRU (Own) | — |
| **Notifications** | R, C | R, C | R (Own) | R (Own) | R (Own) | R (Own) | R (Own) |
| **Analytics** | Platform | Platform | Own `college_id` | Own Courses | Own Cohorts | Own Progress | Own Jobs |

---

## 3. Multi-Tenant Data Isolation Rules

1. **Strict `college_admin` Tenant Boundary:**
   - Every query executed by a `college_admin` **must** filter by `college_id = session.college_id` (enforced both in service queries and PostgreSQL RLS).
   - A `college_admin` from College A **cannot** view student profiles, ID proofs, roll numbers, whitelists, or analytics of College B, nor can they approve `college_addition_requests` (which is restricted to `platform_admin` and `super_admin`).
2. **Student Record Privacy:**
   - Private fields (`id_proof_storage_path`, `rejection_reason`, `phone`, `institutional_email`) are never exposed in public endpoints, community feeds, or to other students.
   - `partner` users only receive a student's name, verified college/degree metadata, and submitted resume **after** the student explicitly submits an `application` to that partner's `job_posting_id`.
3. **Super Admin Accountability:**
   - While `super_admin` has cross-tenant read and governance capabilities, every privileged action (role assignment, manual verification override, certificate revocation, payment refund) **must** write an immutable row to `audit_logs` capturing `actor_id`, `action`, `target_type`, `target_id`, and sanitized `metadata`.

---

## 4. Student Verification State-Based Access Rules

Regardless of holding the `student` role in `user_roles`, feature access is gated by `student_profiles.verification_status`:

| Capability | `unverified` | `pending_review` | `verified` | `rejected` |
| :--- | :---: | :---: | :---: | :---: |
| Edit personal & academic profile | Allowed | Locked (except cancel/support) | Academic fields locked | Allowed (Resubmit flow) |
| Upload ID proof / trigger email/whitelist check | Allowed | Denied (already queued) | N/A | Allowed (Resubmit flow) |
| Browse public course catalog & previews | Allowed | Allowed | Allowed | Allowed |
| Enroll in free/paid courses | Denied* | Denied* | **Allowed** | Denied* |
| Submit course assignments & earn certificates | Denied | Denied | **Allowed** | Denied |
| Join collaborative projects & internships | Denied | Denied | **Allowed** | Denied |
| Apply to placement `job_postings` | Denied | Denied | **Allowed** | Denied |
| Post in global/course community | Read-only | Read-only | **Allowed** | Read-only |

*\*Note: Courses with `courses.requires_verified_student = false` (e.g., open orientation workshops) may allow enrollment prior to verification, but verified status is mandatory for certificates, internships, and placements.*
