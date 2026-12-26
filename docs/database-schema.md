# Database Schema Specification — Nexorium Ed Tech

## 1. PostgreSQL & Supabase Conventions

All database objects live in PostgreSQL (managed by Supabase) under the `public` schema, referencing `auth.users` where user identity is bound.

- **Primary Keys:** `uuid` defaulting to `gen_random_uuid()`. Sequential integer IDs are avoided to prevent enumeration attacks.
- **Foreign Keys:** Strictly enforced with explicit `ON DELETE` behaviors (`RESTRICT` for financial/audit records, `CASCADE` only for tightly owned child rows such as `course_modules` or `project_milestones`).
- **Constraints:** Domain enums are enforced via PostgreSQL `CHECK` constraints (or `CREATE TYPE ... AS ENUM` paired with explicit migration safety) so invalid states cannot be written even by privileged scripts.
- **Timestamps:** Every table includes `created_at timestamptz NOT NULL DEFAULT now()` and `updated_at timestamptz NOT NULL DEFAULT now()` maintained by a shared `set_updated_at()` trigger (except append-only `audit_logs`).
- **Monetary Values:** Stored in smallest currency unit (`integer` / `bigint` **paise** for INR, e.g., `49900` = ₹499.00) with explicit `currency varchar(3) NOT NULL DEFAULT 'INR'`. Floating-point types (`float`, `real`) are strictly prohibited for money.
- **Migrations:** All DDL changes are tracked in versioned SQL files under `supabase/migrations/YYYYMMDDHHMMSS_<description>.sql`.
- **Row Level Security (RLS):** `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` is mandatory on **every** table in `public`. Tables without explicit policies deny all access by default.

---

## 2. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
    profiles ||--o{ user_roles : "has"
    profiles ||--o| student_profiles : "extends"
    profiles ||--o{ audit_logs : "performs"
    colleges ||--o{ student_profiles : "hosts"
    colleges ||--o{ college_approved_students : "whitelists"
    profiles ||--o{ college_addition_requests : "submits"
    colleges ||--o| college_addition_requests : "resolves_to"

    profiles ||--o{ courses : "instructs"
    courses ||--o{ course_modules : "contains"
    course_modules ||--o{ lessons : "contains"
    profiles ||--o{ enrollments : "enrolls"
    courses ||--o{ enrollments : "has"

    lessons ||--o{ assignments : "defines"
    assignments ||--o{ submissions : "receives"
    profiles ||--o{ submissions : "submits"

    projects ||--o{ project_members : "includes"
    projects ||--o{ project_milestones : "tracks"
    profiles ||--o{ project_members : "joins"

    profiles ||--o{ internships : "participates"
    profiles ||--o{ job_postings : "publishes"
    job_postings ||--o{ applications : "receives"
    profiles ||--o{ applications : "applies"

    profiles ||--o{ certificates : "earns"
    courses ||--o{ certificates : "awards"
    profiles ||--o{ payment_orders : "initiates"
    payment_orders ||--o{ payment_transactions : "settles"

    profiles ||--o{ community_posts : "authors"
    community_posts ||--o{ community_replies : "receives"
    profiles ||--o{ notifications : "receives"
```

---

## 3. Core Table Specifications

### 3.1 Identity & Audit

#### `profiles`
Stores base user profile data linked 1:1 with `auth.users`.
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK, FK -> auth.users(id) ON DELETE CASCADE` | Canonical user ID |
| `email` | `citext` | `NOT NULL, UNIQUE` | Case-insensitive email |
| `full_name` | `text` | `NOT NULL` | Legal/display name |
| `phone` | `varchar(20)` | `NULL` | E.164 format (e.g. `+919876543210`) |
| `avatar_path` | `text` | `NULL` | Storage object path (private/signed) |
| `is_active` | `boolean` | `NOT NULL DEFAULT true` | Account suspension flag |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Indexes:** `idx_profiles_email` (`email`), `idx_profiles_is_active` (`is_active`).

#### `user_roles`
Authoritative server-side role assignments. Supports multi-role or college-scoped roles (`college_admin`).
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `user_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE CASCADE` | |
| `role` | `text` | `NOT NULL, CHECK (role IN ('super_admin','platform_admin','college_admin','instructor','mentor','student','partner'))` | |
| `college_id` | `uuid` | `NULL, FK -> colleges(id) ON DELETE RESTRICT` | Required when `role = 'college_admin'`; `NULL` otherwise |
| `assigned_by` | `uuid` | `NULL, FK -> profiles(id) ON DELETE SET NULL` | Admin who granted role |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Constraints:** `UNIQUE (user_id, role, college_id)`; `CHECK ((role = 'college_admin' AND college_id IS NOT NULL) OR (role <> 'college_admin'))`.  
**Indexes:** `idx_user_roles_user_id` (`user_id`), `idx_user_roles_college_id` (`college_id`).

#### `audit_logs`
Append-only immutable security and governance trail. Updates and deletes are blocked via RLS and triggers.
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `actor_id` | `uuid` | `NULL, FK -> profiles(id) ON DELETE SET NULL` | `NULL` only for system/webhook events |
| `actor_role` | `text` | `NOT NULL` | Role active during action |
| `action` | `text` | `NOT NULL` | e.g. `student.verification.approved`, `role.assigned` |
| `target_type` | `text` | `NOT NULL` | e.g. `student_profile`, `college`, `payment_order` |
| `target_id` | `uuid` | `NULL` | Target record UUID |
| `metadata` | `jsonb` | `NOT NULL DEFAULT '{}'::jsonb` | Sanitized diff/reason; **never** secrets or raw PII dumps |
| `ip_address` | `inet` | `NULL` | Request IP |
| `user_agent` | `text` | `NULL` | Truncated user-agent |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Append-only timestamp |

**Indexes:** `idx_audit_logs_actor_id` (`actor_id`), `idx_audit_logs_target` (`target_type`, `target_id`), `idx_audit_logs_created_at` (`created_at DESC`).

---

### 3.2 Colleges & Student Onboarding

#### `colleges`
Canonical pan-India college directory.
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `name` | `text` | `NOT NULL` | Official institution name |
| `normalized_name` | `text` | `NOT NULL` | Lowercase trimmed name for dedup |
| `aishe_code` | `varchar(32)` | `NULL, UNIQUE` | Official AISHE / UGC / AICTE code |
| `university_name` | `text` | `NOT NULL` | Affiliating or autonomous university |
| `state` | `text` | `NOT NULL` | Indian state / UT |
| `district` | `text` | `NOT NULL` | District |
| `city` | `text` | `NULL` | City / town |
| `is_partner` | `boolean` | `NOT NULL DEFAULT false` | True for Path A partner colleges |
| `allowed_email_domains` | `text[]` | `NOT NULL DEFAULT '{}'` | Verified institutional domains (e.g. `{'iitb.ac.in'}`) |
| `is_active` | `boolean` | `NOT NULL DEFAULT true` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Indexes:** `idx_colleges_state_district` (`state`, `district`), `idx_colleges_normalized_name` (`normalized_name`), `idx_colleges_is_partner` (`is_partner`).

#### `college_addition_requests`
Supports Path C (`unlisted_college`) when a student's college is not in `colleges`.
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `requested_by` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE CASCADE` | Submitting user |
| `proposed_name` | `text` | `NOT NULL` | Student-submitted college name |
| `university_name` | `text` | `NOT NULL` | Affiliating university |
| `state` | `text` | `NOT NULL` | |
| `district` | `text` | `NOT NULL` | |
| `website_url` | `text` | `NULL` | Official college URL for verification |
| `aishe_code` | `varchar(32)` | `NULL` | Optional AISHE code |
| `status` | `text` | `NOT NULL DEFAULT 'pending', CHECK (status IN ('pending','approved','rejected','merged'))` | |
| `resolved_college_id` | `uuid` | `NULL, FK -> colleges(id) ON DELETE SET NULL` | Linked upon approval or duplicate merge |
| `reviewed_by` | `uuid` | `NULL, FK -> profiles(id) ON DELETE SET NULL` | Platform/Super Admin |
| `rejection_reason` | `text` | `NULL` | Required if `status = 'rejected'` |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Indexes:** `idx_college_requests_status` (`status`), `idx_college_requests_requested_by` (`requested_by`).

#### `student_profiles`
Comprehensive academic profile and anti-spoofing verification state for every student.
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `user_id` | `uuid` | `NOT NULL, UNIQUE, FK -> profiles(id) ON DELETE CASCADE` | |
| `college_id` | `uuid` | `NULL, FK -> colleges(id) ON DELETE RESTRICT` | `NULL` only while `unlisted_college` request is pending |
| `college_addition_request_id` | `uuid` | `NULL, FK -> college_addition_requests(id) ON DELETE SET NULL` | Set for Path C onboarding |
| `registration_category` | `text` | `NOT NULL, CHECK (registration_category IN ('partner_college','non_partner_college','unlisted_college'))` | Onboarding path (A, B, or C) |
| `state` | `text` | `NOT NULL` | Indian state / UT |
| `district` | `text` | `NOT NULL` | District |
| `university_name` | `text` | `NOT NULL` | University name |
| `college_name_snapshot` | `text` | `NOT NULL` | Canonical or requested college name |
| `degree` | `text` | `NOT NULL` | e.g. `B.Tech`, `BCA`, `MCA`, `B.Sc` |
| `course` | `text` | `NOT NULL` | e.g. `Computer Science & Engineering` |
| `department` | `text` | `NOT NULL` | e.g. `CSE`, `ECE` |
| `academic_year` | `smallint` | `NOT NULL, CHECK (academic_year BETWEEN 1 AND 6)` | Current year of study |
| `semester` | `smallint` | `NOT NULL, CHECK (semester BETWEEN 1 AND 12)` | Current semester |
| `roll_number` | `varchar(64)` | `NOT NULL` | Institutional roll / registration number |
| `institutional_email` | `citext` | `NULL` | Optional `.ac.in` / `.edu.in` email |
| `id_proof_storage_path` | `text` | `NULL` | Private bucket object path |
| `verification_status` | `text` | `NOT NULL DEFAULT 'unverified', CHECK (verification_status IN ('unverified','pending_review','verified','rejected'))` | |
| `verification_method` | `text` | `NULL, CHECK (verification_method IN ('domain_email','whitelist_match','document_review'))` | Server-set upon verification |
| `verified_by` | `uuid` | `NULL, FK -> profiles(id) ON DELETE SET NULL` | Null if automated (`domain_email`/`whitelist_match`) |
| `verified_at` | `timestamptz` | `NULL` | |
| `rejection_reason` | `text` | `NULL` | Mandatory when `verification_status = 'rejected'` |
| `resubmission_count` | `integer` | `NOT NULL DEFAULT 0` | Tracks resubmissions for rate/abuse control |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Constraints:** `CHECK ((verification_status = 'rejected' AND rejection_reason IS NOT NULL) OR (verification_status <> 'rejected'))`.  
**Indexes:** `idx_student_profiles_college_id` (`college_id`), `idx_student_profiles_verification_status` (`verification_status`), `idx_student_profiles_college_roll` (`college_id`, `roll_number`).

#### `college_approved_students`
Pre-approved student roster uploaded by verified `college_admin` or `platform_admin` for instant whitelist matching.
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `college_id` | `uuid` | `NOT NULL, FK -> colleges(id) ON DELETE CASCADE` | |
| `roll_number` | `varchar(64)` | `NOT NULL` | |
| `institutional_email` | `citext` | `NULL` | |
| `full_name` | `text` | `NOT NULL` | |
| `degree` | `text` | `NOT NULL` | |
| `graduation_year` | `smallint` | `NOT NULL` | |
| `is_claimed` | `boolean` | `NOT NULL DEFAULT false` | Prevents duplicate claims of one roll number |
| `claimed_by_user_id` | `uuid` | `NULL, FK -> profiles(id) ON DELETE SET NULL` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Constraints:** `UNIQUE (college_id, roll_number)`.  
**Indexes:** `idx_approved_students_email` (`college_id`, `institutional_email`).

---

### 3.3 LMS & Assessments

#### `courses`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `slug` | `text` | `NOT NULL, UNIQUE` | URL-safe identifier |
| `title` | `text` | `NOT NULL` | |
| `description` | `text` | `NOT NULL` | |
| `instructor_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE RESTRICT` | |
| `price_paise` | `integer` | `NOT NULL DEFAULT 0, CHECK (price_paise >= 0)` | `0` for free courses |
| `currency` | `varchar(3)` | `NOT NULL DEFAULT 'INR'` | |
| `status` | `text` | `NOT NULL DEFAULT 'draft', CHECK (status IN ('draft','published','archived'))` | |
| `requires_verified_student` | `boolean` | `NOT NULL DEFAULT true` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Indexes:** `idx_courses_status` (`status`), `idx_courses_instructor_id` (`instructor_id`).

#### `course_modules`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `course_id` | `uuid` | `NOT NULL, FK -> courses(id) ON DELETE CASCADE` | |
| `title` | `text` | `NOT NULL` | |
| `position` | `integer` | `NOT NULL, CHECK (position >= 1)` | Display order |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Constraints:** `UNIQUE (course_id, position)`.

#### `lessons`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `module_id` | `uuid` | `NOT NULL, FK -> course_modules(id) ON DELETE CASCADE` | |
| `title` | `text` | `NOT NULL` | |
| `content_type` | `text` | `NOT NULL, CHECK (content_type IN ('video','article','assignment'))` | |
| `video_asset_id` | `text` | `NULL` | Cloudflare Stream / Mux asset ID |
| `body_markdown` | `text` | `NULL` | Article/notes content |
| `duration_seconds` | `integer` | `NULL, CHECK (duration_seconds >= 0)` | |
| `position` | `integer` | `NOT NULL, CHECK (position >= 1)` | |
| `is_preview` | `boolean` | `NOT NULL DEFAULT false` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Constraints:** `UNIQUE (module_id, position)`.

#### `enrollments`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `student_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE CASCADE` | |
| `course_id` | `uuid` | `NOT NULL, FK -> courses(id) ON DELETE RESTRICT` | |
| `payment_order_id` | `uuid` | `NULL, FK -> payment_orders(id) ON DELETE SET NULL` | Required for paid courses |
| `status` | `text` | `NOT NULL DEFAULT 'active', CHECK (status IN ('active','completed','revoked'))` | |
| `progress_percent` | `smallint` | `NOT NULL DEFAULT 0, CHECK (progress_percent BETWEEN 0 AND 100)` | |
| `completed_at` | `timestamptz` | `NULL` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Constraints:** `UNIQUE (student_id, course_id)`.  
**Indexes:** `idx_enrollments_course_id` (`course_id`), `idx_enrollments_student_id` (`student_id`).

#### `assignments`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `lesson_id` | `uuid` | `NOT NULL, FK -> lessons(id) ON DELETE CASCADE` | |
| `title` | `text` | `NOT NULL` | |
| `instructions` | `text` | `NOT NULL` | |
| `max_score` | `integer` | `NOT NULL, CHECK (max_score > 0)` | |
| `due_at` | `timestamptz` | `NULL` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

#### `submissions`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `assignment_id` | `uuid` | `NOT NULL, FK -> assignments(id) ON DELETE CASCADE` | |
| `student_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE CASCADE` | |
| `submission_url` | `text` | `NULL` | e.g. GitHub repo URL |
| `file_storage_path` | `text` | `NULL` | Private bucket path |
| `notes` | `text` | `NULL` | |
| `status` | `text` | `NOT NULL DEFAULT 'submitted', CHECK (status IN ('submitted','under_review','graded','resubmit_requested'))` | |
| `score` | `integer` | `NULL, CHECK (score >= 0)` | |
| `graded_by` | `uuid` | `NULL, FK -> profiles(id) ON DELETE SET NULL` | Instructor / Mentor |
| `feedback` | `text` | `NULL` | |
| `graded_at` | `timestamptz` | `NULL` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Constraints:** `UNIQUE (assignment_id, student_id)`.  
**Indexes:** `idx_submissions_assignment_status` (`assignment_id`, `status`).

---

### 3.4 Projects, Internships & Placements

#### `projects`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `title` | `text` | `NOT NULL` | |
| `description` | `text` | `NOT NULL` | |
| `mentor_id` | `uuid` | `NULL, FK -> profiles(id) ON DELETE SET NULL` | |
| `college_id` | `uuid` | `NULL, FK -> colleges(id) ON DELETE SET NULL` | Optional campus scoping |
| `status` | `text` | `NOT NULL DEFAULT 'open', CHECK (status IN ('open','in_progress','completed','archived'))` | |
| `max_members` | `smallint` | `NOT NULL DEFAULT 4, CHECK (max_members BETWEEN 1 AND 20)` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

#### `project_members`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `project_id` | `uuid` | `NOT NULL, FK -> projects(id) ON DELETE CASCADE` | |
| `student_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE CASCADE` | |
| `member_role` | `text` | `NOT NULL DEFAULT 'contributor', CHECK (member_role IN ('lead','contributor'))` | |
| `joined_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Constraints:** `UNIQUE (project_id, student_id)`.

#### `project_milestones`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `project_id` | `uuid` | `NOT NULL, FK -> projects(id) ON DELETE CASCADE` | |
| `title` | `text` | `NOT NULL` | |
| `due_at` | `timestamptz` | `NULL` | |
| `status` | `text` | `NOT NULL DEFAULT 'pending', CHECK (status IN ('pending','submitted','approved','changes_requested'))` | |
| `reviewed_by` | `uuid` | `NULL, FK -> profiles(id) ON DELETE SET NULL` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

#### `internships`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `student_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE CASCADE` | |
| `partner_id` | `uuid` | `NULL, FK -> profiles(id) ON DELETE SET NULL` | Employer partner if external |
| `mentor_id` | `uuid` | `NULL, FK -> profiles(id) ON DELETE SET NULL` | Assigned mentor |
| `title` | `text` | `NOT NULL` | |
| `domain` | `text` | `NOT NULL` | e.g. `Full-Stack Engineering` |
| `start_date` | `date` | `NOT NULL` | |
| `end_date` | `date` | `NOT NULL, CHECK (end_date >= start_date)` | |
| `status` | `text` | `NOT NULL DEFAULT 'active', CHECK (status IN ('active','completed','terminated'))` | |
| `evaluation_notes` | `text` | `NULL` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Indexes:** `idx_internships_student_id` (`student_id`), `idx_internships_mentor_id` (`mentor_id`).

#### `job_postings`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `partner_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE RESTRICT` | Employer/Partner user |
| `company_name` | `text` | `NOT NULL` | |
| `title` | `text` | `NOT NULL` | |
| `description` | `text` | `NOT NULL` | |
| `opportunity_type` | `text` | `NOT NULL, CHECK (opportunity_type IN ('internship','full_time','apprenticeship'))` | |
| `location` | `text` | `NOT NULL` | City or `Remote` |
| `stipend_or_ctc_inr` | `text` | `NULL` | Display range |
| `eligible_degrees` | `text[]` | `NOT NULL DEFAULT '{}'` | Empty = all degrees |
| `target_college_id` | `uuid` | `NULL, FK -> colleges(id) ON DELETE SET NULL` | `NULL` = pan-India open |
| `status` | `text` | `NOT NULL DEFAULT 'open', CHECK (status IN ('draft','open','closed'))` | |
| `application_deadline` | `timestamptz` | `NULL` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Indexes:** `idx_job_postings_status` (`status`), `idx_job_postings_partner_id` (`partner_id`).

#### `applications`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `job_posting_id` | `uuid` | `NOT NULL, FK -> job_postings(id) ON DELETE CASCADE` | |
| `student_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE CASCADE` | Must be `verified` student |
| `resume_storage_path` | `text` | `NOT NULL` | Private storage path |
| `cover_note` | `text` | `NULL` | |
| `status` | `text` | `NOT NULL DEFAULT 'applied', CHECK (status IN ('applied','shortlisted','interviewing','offered','rejected','withdrawn'))` | |
| `updated_by` | `uuid` | `NULL, FK -> profiles(id) ON DELETE SET NULL` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Constraints:** `UNIQUE (job_posting_id, student_id)`.  
**Indexes:** `idx_applications_job_status` (`job_posting_id`, `status`).

---

### 3.5 Certificates, Payments, Community & Notifications

#### `certificates`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `certificate_code` | `varchar(64)` | `NOT NULL, UNIQUE` | Public verification token (e.g. `NX-2026-XXXX`) |
| `student_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE RESTRICT` | |
| `course_id` | `uuid` | `NULL, FK -> courses(id) ON DELETE RESTRICT` | |
| `internship_id` | `uuid` | `NULL, FK -> internships(id) ON DELETE RESTRICT` | |
| `title` | `text` | `NOT NULL` | |
| `issued_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `revoked_at` | `timestamptz` | `NULL` | Non-null if revoked |
| `revocation_reason` | `text` | `NULL` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Constraints:** `CHECK (course_id IS NOT NULL OR internship_id IS NOT NULL)`.  
**Indexes:** `idx_certificates_code` (`certificate_code`), `idx_certificates_student_id` (`student_id`).

#### `payment_orders`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `student_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE CASCADE` | |
| `course_id` | `uuid` | `NOT NULL, FK -> courses(id) ON DELETE RESTRICT` | |
| `amount_paise` | `integer` | `NOT NULL, CHECK (amount_paise > 0)` | Computed server-side from `courses.price_paise` |
| `currency` | `text` | `NOT NULL DEFAULT 'INR'` | Validated against webhook currency on settlement |
| `idempotency_key` | `text` | `NOT NULL, UNIQUE` | Prevents duplicate order creation |
| `gateway_order_id` | `text` | `NULL, UNIQUE` | Razorpay `order_id` |
| `status` | `text` | `NOT NULL DEFAULT 'created', CHECK (status IN ('created','paid','failed','expired','refunded'))` | Guarded by transition trigger `trg_payment_orders_status_transition` (BUG-017) |
| `receipt` | `text` | `NULL`, partial `UNIQUE` where non-null | Deterministic provider correlation ID (`nx_<uuid_no_hyphens>`, 35 chars <= Razorpay 40-char limit), added in `20261226000003` (BUG-007) |
| `gateway_status` | `text` | `NULL`, `CHECK (gateway_status IN ('reserving','ready','unknown','failed_definite'))` | Order-creation coordination lifecycle (distinct from financial `status`), added in `20261226000003` |
| `reservation_expires_at` | `timestamptz` | `NULL` | Lease expiry timestamp for in-flight `'reserving'` slots, added in `20261226000003` |
| `last_error_code` | `text` | `NULL` | Short non-sensitive coordination/recovery error code, added in `20261226000003` |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Maintained by `trg_payment_orders_updated_at` |

**Indexes:**
- `idx_payment_orders_student_id` (`student_id`)
- `idx_payment_orders_course_status` (`course_id`, `status`)
- `uq_payment_orders_active_student_course` (`student_id`, `course_id`) **`WHERE status = 'created'`** (BUG-007, migration `20261226000003` — enforces at most one open active order per student/course across concurrent instances and idempotency keys)
- `uq_payment_orders_receipt` (`receipt`) **`WHERE receipt IS NOT NULL`** (BUG-007, migration `20261226000003`)

**Status transition guard (BUG-017, migration `20261226000001`):** `enforce_payment_order_status_transition()` allows `created -> paid|failed|expired`, `failed -> paid`, `expired -> paid`, `paid -> refunded` (same-status updates allowed; `refunded` is terminal). It prevents late `payment.failed` events or any other write from downgrading a `paid` order.

**Order coordination RPCs (BUG-007, migration `20261226000003`, `SECURITY DEFINER`, `SET search_path = ''`, `service_role`-only):**
- `public.reserve_payment_order(p_student_id, p_course_id, p_amount_paise, p_currency, p_idempotency_key, p_lease_seconds, p_max_order_age_seconds)` — acquires a transaction-scoped `pg_advisory_xact_lock` on `(student_id, course_id)`, checks enrollment, `idempotency_key`, active open orders, price/currency drift, and stale leases, and returns one of `reserved`, `reuse_existing`, `reservation_in_progress`, `recovery_required`, `already_enrolled`, `already_paid`, `idempotency_conflict`, `idempotency_key_exhausted`, `invalid_state`, or `invalid_payload`. Releases the DB lock before any external HTTP call.
- `public.finalize_payment_order_reservation(p_order_id, p_gateway_order_id, p_amount_paise, p_currency)` — verifies exact amount/currency match and transitions `reserving -> ready`.
- `public.fail_payment_order_reservation(p_order_id, p_outcome, p_error_code)` — marks definite failure (`status = 'failed'`, `gateway_status = 'failed_definite'`) or unknown outcome (`status = 'created'`, `gateway_status = 'unknown'`).
- `public.claim_payment_order_recovery(p_order_id, p_lease_seconds)` — atomically grants one caller a recovery lease to query Razorpay `GET /v1/orders?receipt=...`.

**Required Phase 1 Migration Execution Order:**
1. Original seven migrations (`20261203000001` through `20261203000007`).
2. `20261226000001_bug017_atomic_payment_settlement.sql`.
3. `20261226000002_bug017_c1_reconciliation_hardening.sql`.
4. Read-only preflight: `tests/db/bug007-order-migration-preflight.sql` (must report `readyForMigration: true`; compatible with pre-`20261226000003` schema; zero PII/DML).
5. `20261226000003_bug007_order_coordination.sql`.

**Rollback guidance:** Columns and RPCs in `20261226000003` are additive; application rollback does not require dropping columns or deleting financial rows. Always take a pre-migration backup per `docs/backup-and-recovery.md`.

#### `payment_transactions`
Settlement & webhook event ledger, written only by the atomic settlement RPC (or trusted backend).
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `order_id` | `uuid` | `NOT NULL, FK -> payment_orders(id) ON DELETE RESTRICT` | |
| `gateway_payment_id` | `text` | `NULL, UNIQUE` | Razorpay `payment_id` (ensures webhook idempotency) |
| `webhook_event_id` | `text` | `NULL, UNIQUE` | SHA-256 event fingerprint derived from verified payload (`eventType:paymentId:rawBody`) |
| `amount_paise` | `integer` | `NOT NULL, CHECK (amount_paise > 0)` | Must equal `payment_orders.amount_paise` at settlement |
| `status` | `text` | `NOT NULL, CHECK (status IN ('captured','failed','refunded'))` | |
| `signature_verified` | `boolean` | `NOT NULL DEFAULT false` | true for webhook-verified writes |
| `raw_event_summary` | `jsonb` | `NOT NULL DEFAULT '{}'::jsonb` | Sanitized summary: event type, gateway IDs, method, `currency`, `amountPaise`; reconciliation rows also carry `reconciliationRequired`, `reconciliationReason`, `existingCapturedTransactionId`, `amountMatchesOrder`, `currencyMatchesOrder`. No secrets/raw PII |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Indexes:** `idx_payment_transactions_order_id` (`order_id`).

**Atomic settlement function (BUG-017, migrations `20261226000001` + `20261226000002`):** `public.process_razorpay_payment_webhook(p_event_type, p_gateway_order_id, p_gateway_payment_id, p_webhook_event_id, p_amount_paise, p_currency, p_raw_event_summary)` is `SECURITY DEFINER`, `SET search_path = ''`, locks the order row `FOR UPDATE`, deduplicates/conflicts on `webhook_event_id`/`gateway_payment_id` first, then validates amount/currency against the order, and in one PostgreSQL transaction records the transaction, marks the order `paid` (or `failed` only from `created`), and inserts an `active` enrollment only when none exists. A captured transaction against an already-`paid` order is durably recorded as a reconciliation-required capture (`reconciliationRequired: true` in `raw_event_summary`, outcome `reconciliation_required`) without modifying the order, enrollment, or progress; a capture on a `refunded` order returns `invalid_state` with no writes. Each new ledger row stores `currency` and `amountPaise` in `raw_event_summary`. Migration `20261226000002` replaces the function with the C1 reconciliation behavior and re-asserts grants without adding tables, columns, or statuses. Execute is revoked from `PUBLIC`/`anon`/`authenticated` and granted only to `service_role`.

**Read-only historical audit (P1-T01-C1):** `tests/db/bug017-reconciliation-audit.sql` is a single `WITH ... SELECT` query over `payment_orders`, `payment_transactions`, `enrollments`, `lessons`, `course_modules`, and `lesson_progress`. It returns one JSON array of findings (order/transaction/student/course UUIDs and payment metadata only) without modifying data; see `docs/remediation/phase-1/P1-T01-C1-final-hardening.md` §7 for the check codes and manual remediation guidance.

#### `community_posts`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `author_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE CASCADE` | |
| `course_id` | `uuid` | `NULL, FK -> courses(id) ON DELETE CASCADE` | `NULL` = general community |
| `college_id` | `uuid` | `NULL, FK -> colleges(id) ON DELETE CASCADE` | Optional campus feed |
| `title` | `text` | `NOT NULL` | |
| `body` | `text` | `NOT NULL` | |
| `is_pinned` | `boolean` | `NOT NULL DEFAULT false` | |
| `is_hidden` | `boolean` | `NOT NULL DEFAULT false` | Moderation flag |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Indexes:** `idx_community_posts_course` (`course_id`, `created_at DESC`), `idx_community_posts_college` (`college_id`, `created_at DESC`).

#### `community_replies`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `post_id` | `uuid` | `NOT NULL, FK -> community_posts(id) ON DELETE CASCADE` | |
| `author_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE CASCADE` | |
| `body` | `text` | `NOT NULL` | |
| `is_hidden` | `boolean` | `NOT NULL DEFAULT false` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Indexes:** `idx_community_replies_post_id` (`post_id`, `created_at ASC`).

#### `notifications`
| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT gen_random_uuid()` | |
| `user_id` | `uuid` | `NOT NULL, FK -> profiles(id) ON DELETE CASCADE` | |
| `channel` | `text` | `NOT NULL DEFAULT 'in_app', CHECK (channel IN ('in_app','email','both'))` | |
| `title` | `text` | `NOT NULL` | |
| `message` | `text` | `NOT NULL` | |
| `action_url` | `text` | `NULL` | Safe relative app path |
| `is_read` | `boolean` | `NOT NULL DEFAULT false` | |
| `read_at` | `timestamptz` | `NULL` | |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | |

**Indexes:** `idx_notifications_user_unread` (`user_id`, `is_read`, `created_at DESC`).

## Notification worker

Migration 20261226000006 follows 20261226000005. It keeps notification_outbox and notifications intact and adds a partial processing lease index. Service-role RPCs enqueue_notification_deliveries, notification_delivery_status, claim_notification_outbox_batch, begin_notification_email and finish_notification_delivery handle durable operations with an empty search path. The last function inserts in-app rows and completes processing under the same row lock. Existing notification recipient RLS remains in force. See the [worker report](remediation/phase-2/P2-T07-F1-C1-worker-infrastructure.md).
