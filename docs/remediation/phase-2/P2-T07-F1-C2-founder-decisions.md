# P2-T07-F1-C2 — Founder & Product Decisions Required

**Task:** P2-T07-F1-C2 (Parent: P2-T07-F1)  
**Bug ID:** BUG-032  
**Date:** 2026-12-26

The following events and policies require explicit product/founder approval before implementation or expansion. None were invented or silently aliased during C2.

---

## 1. EVT-002 / EVT-003 — Account Verification Approval / Rejection
- **Current state:** Supabase Auth handles email confirmation and password recovery directly. Nexorium's own verification approval/rejection workflow operates on **student academic verification** (`EVT-005` / `EVT-006`).
- **Decision needed:** Confirm whether `EVT-002` / `EVT-003` should be formally retired/merged into `EVT-005` / `EVT-006`, or whether a separate platform-level account verification approval workflow is planned.

## 2. EVT-007 — Student Verification Resubmission Requested
- **Current state:** `ReviewStudentVerificationInput` only allows `verified | rejected`. Students are informed in the rejection email/in-app message that they may resubmit.
- **Decision needed:** Decide whether to introduce a distinct `resubmission_requested` database status (separate from `rejected`) or keep the two-state review model.

## 3. EVT-013 — Course Published Audience Scope
- **Current state:** Wired strictly to actively enrolled students of that course on transition from non-published → `published`.
- **Decision needed:** Confirm whether publishing a new course should also notify prospective students, college cohorts, or waitlisted learners (and define opt-in/preference rules).

## 4. EVT-014 / EVT-035 / EVT-036 — Course & Targeted Announcements (Dependency: BUG-029)
- **Current state:** Only `NotificationsService.broadcastAnnouncement` exists (direct DB insert with college scoping). No dedicated course-level announcement workflow exists. Authorization remediation for announcements is tracked separately under **BUG-029**.
- **Decision needed:** Approve BUG-029 authorization boundaries and define audience-targeting criteria beyond `college_id` (e.g., course enrollment, batch, department, verification status) before enabling outbox-backed targeted or course announcements.

## 5. EVT-027 — Career Application `selected` vs `offered` Status
- **Current state:** The application status enum supports `offered`, NOT `selected`. C2 intentionally does **not** treat `offered` as `selected`.
- **Decision needed:** Confirm whether `selected` should be added as a distinct status (e.g., after offer acceptance) or formally mapped to `offered`.

## 6. EVT-030 — Project Assignment
- **Current state:** No dedicated project assignment operation exists in `src/modules/projects`. Students join projects voluntarily via `joinProjectTeam`.
- **Decision needed:** Confirm whether an instructor/mentor "assign student to project" workflow is desired or if `EVT-030` should be marked **Not Applicable**.

## 7. EVT-031 — Project Team Membership Transitions
- **Current state:** Only `joinProjectTeam` exists. Team leave, removal, and role-change transitions do not exist.
- **Decision needed:** Confirm which additional membership transitions should exist and who receives each notification (leaving member, team lead, mentor, full team).

## 8. Paid Enrollment Dual Notification Policy (EVT-012 + EVT-015)
- **Current state:** Both `payment.captured.settled` (`EVT-015`) and `enrollment.activated` (`EVT-012`) are emitted on authoritative settlement for traceability.
- **Decision needed:** Confirm whether students should continue receiving both transactional emails or consolidate into a single combined "Payment Confirmed & Enrolled" email while retaining both internal event records.

## 9. Missing Transactional Email Templates (Scope of P2-T07-F1-C3)
The following wired events currently deliver **in-app only** until approved email templates are added in **P2-T07-F1-C3**:
- `EVT-004` (`verification.submitted`)
- `EVT-008`, `EVT-009`, `EVT-010` (`college.request.*`)
- `EVT-013` (`course.published`)
- `EVT-016` (`payment.failed`)
- `EVT-017` (`payment.reconciliation_required` — ops staff only)
- `EVT-018` (`assignment.published`)
- `EVT-019` (`assignment.submitted`)
- `EVT-021` (`assignment.resubmission_requested`)
- `EVT-023` (`certificate.status_changed`)
- `EVT-024`, `EVT-028` (`internship/placement.application.submitted`)
- `EVT-031`, `EVT-032`, `EVT-033`, `EVT-034` (`project.*`)
