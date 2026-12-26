# P2-T06 — College Onboarding Validation (BUG-047)

- **Phase:** 2 — Fast-Track Batch 2
- **Task ID:** P2-T06
- **Bug ID:** BUG-047
- **Priority:** P1 — High
- **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`
- **Status:** **LOCALLY RESOLVED — Staging verification pending**
- **Production Readiness:** NOT READY / Production deployment NOT AUTHORIZED

## 1. Root Cause Confirmed

`StudentOnboardingWizard.tsx` allowed clicking `Submit Unlisted College Request` even when required fields (`collegeName`, `universityName`, `state`, `district`) were empty or whitespace-only, did not lock the button against duplicate submissions after creation, did not clear incompatible college selections when switching onboarding paths (`partner_college` / `non_partner_college` / `unlisted_college`), and lacked `catch` error handling on network failures.

## 2. Implementation Summary

Updated `src/modules/students/components/StudentOnboardingWizard.tsx`:
- Added `handleSwitchCategory` clearing incompatible `selectedCollege`, `colleges`, `searchQuery`, and `unlistedWebsite` when switching onboarding paths while preserving valid shared academic profile fields.
- Added explicit required field inputs inside Path C (`Proposed College Name`, `University Name`, `State`, `District`, optional `Official Website URL`) with inline validation, whitespace-only rejection, URL format check, disabled button while incomplete, and duplicate-request lock (`Request Submitted (Pending Review)`) once submitted.
- Added `try/catch` network failure handling on college search, unlisted college request submission, and academic profile save, preserving all user input on error.
- Preserved server-side Zod validation (`createCollegeAdditionRequestSchema`) and manual admin approval requirements (never auto-approves unlisted colleges).

Zero new database migrations required.

## 3. Verification Results

- `tests/e2e/onboarding-and-notifications.spec.ts` — verified disabled incomplete form, valid submission, pending review lock, zero horizontal overflow at `360px` & `1440px`.
- Existing `students.service.test.ts` (5 tests) and `colleges.service.test.ts` (3 tests) remain passing.
- Screenshots saved under `docs/remediation/phase-2/evidence/P2-T06/` (`onboarding-360.png`, `onboarding-1440.png`).

## 4. Remaining Limitations

- Live Supabase Auth/Storage staging verification of the full student-to-admin approval workflow remains pending.
