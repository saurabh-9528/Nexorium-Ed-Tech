import { describe, expect, it, vi } from "vitest";
import { InMemoryRateLimiter } from "@/shared/lib/rate-limit";
import { issueCourseCertificate } from "@/modules/certificates/services/certificates.service";
import type { CertificatesRepository } from "@/modules/certificates/repositories/certificates.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

const STUDENT_ID = "11111111-1111-4111-8111-111111111111";
const COURSE_ID = "22222222-2222-4222-8222-222222222222";

const actor: AuthenticatedContext = {
  userId: STUDENT_ID,
  email: "stu@nexorium.in",
  profile: {
    id: STUDENT_ID,
    email: "stu@nexorium.in",
    fullName: "Aarav",
    mobile: null,
    accountStatus: "active",
    isActive: true,
  },
  roles: [{ id: "r1", userId: STUDENT_ID, role: "student", collegeId: null }],
  activeRoles: ["student"],
  partnerCollegeId: null,
};

describe("BUG-020 certificate number entropy and collision retry", () => {
  it("uses a 12-hex-character token and retries on unique violation", async () => {
    const seenNumbers: string[] = [];
    let attempt = 0;
    const repo: CertificatesRepository = {
      getCourseInfo: async () => ({
        id: COURSE_ID,
        title: "Full Stack",
        instructorId: "33333333-3333-4333-8333-333333333333",
        requiresVerifiedStudent: true,
      }),
      getEnrollment: async () => ({
        id: "44444444-4444-4444-8444-444444444444",
        status: "completed",
        progressPercent: 100,
      }),
      getStudentVerificationStatus: async () => "verified",
      getExistingCertificate: async () => null,
      createCertificate: async (params) => {
        seenNumbers.push(params.certificateNumber);
        attempt++;
        if (attempt === 1) {
          throw new Error("duplicate key value violates unique constraint (23505)");
        }
        return {
          id: "55555555-5555-4555-8555-555555555555",
          studentId: params.studentId,
          courseId: params.courseId,
          enrollmentId: params.enrollmentId,
          certificateNumber: params.certificateNumber,
          verificationCode: params.verificationCode,
          status: "issued",
          revocationReason: null,
          issuedAt: "2026-12-27T00:00:00.000Z",
          revokedAt: null,
        };
      },
      getCertificateById: async () => null,
      revokeCertificate: async () => {
        throw new Error("unused");
      },
      verifyPublicByCode: async () => null,
      listStudentCertificates: async () => [],
    };

    const cert = await issueCourseCertificate(
      actor,
      STUDENT_ID,
      COURSE_ID,
      { ipAddress: "127.0.0.1", userAgent: "vitest" },
      {
        repo,
        rateLimiter: new InMemoryRateLimiter(),
        audit: vi.fn(),
        notificationDeps: createNotificationTestDeps({
          profileName: "Aarav",
          courseTitle: "Full Stack",
        }).deps,
      }
    );

    expect(attempt).toBe(2);
    expect(seenNumbers[1]).toMatch(/^NX-\d{4}-[0-9A-F]{12}$/);
    expect(cert.certificateNumber).toBe(seenNumbers[1]);
  });
});
