# Founder Actions Required Before Production Launch

1. **Product Policy Decisions:**
   - **`EVT-002` / `EVT-003`:** Retire/merge separate account verification events into student verification (`EVT-005` / `EVT-006`) or define a new workflow.
   - **`EVT-007`:** Decide whether to add a distinct `resubmission_requested` student verification status.
   - **`EVT-013`:** Confirm `course.published` audience scope (currently enrolled students only).
   - **`EVT-027`:** Confirm whether application status `selected` should be added separately from `offered`.
   - **`EVT-030`:** Confirm whether manual project-assignment workflow is needed or Not Applicable.
   - **`EVT-031`:** Confirm whether team leave/removal/role-change events are desired.
   - **Paid Enrollment Email Policy (`EVT-012` + `EVT-015`):** Keep both confirmation emails or consolidate into one while preserving both internal event records.
2. **External Credentials & Staging Approvals:** Complete items in [EXTERNAL_PROVIDER_CHECKLIST.md](EXTERNAL_PROVIDER_CHECKLIST.md).
3. **Dependency Audit (`DEP-AUDIT-1`):** Run `npm audit` outside the sandbox and approve minimal compatible patched upgrades.
4. **Git & Release Decision:** Approve final commit, push, CI run, staging deploy, and separate manual production release (`EXT-PROD-1`).
