# Certificates Module

- **Purpose:** Issue, revoke, share, and publicly verify course completion certificates with 48-bit entropy numbers (`randomBytes(6)`) and collision retry.
- **Roles:** `student` (self-claim completed), `instructor` (own course), `platform_admin` / `super_admin` (issue/revoke), public (verify by code).
- **UI Routes:** `/dashboard/certificates`, `/verify/[code]`, `/certificates/verify/[code]`.
- **API Routes:** `/api/v1/certificates/issue`, `/api/v1/certificates/me`, `/api/v1/certificates/[certificateId]/revoke`, `/api/v1/certificates/verify/[code]`.
- **Components:** `PublicCertificateVerifyView.tsx`, `CertificateShareActions.tsx`.
- **Tests:** `certificates.service.test.ts`, `certificate-verification.test.ts`, `certificate-entropy-b2.test.ts`.
