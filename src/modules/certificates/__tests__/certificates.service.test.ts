import { describe, expect, it, vi } from "vitest";
import { InMemoryRateLimiter } from "@/shared/lib/rate-limit";
import {
  issueCourseCertificate,
  revokeCertificate,
} from "@/modules/certificates/services/certificates.service";
import type { CertificatesRepository } from "@/modules/certificates/repositories/certificates.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type { CertificateDTO } from "@/modules/certificates/types/certificates.types";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

function makeContext(
  id: string,
  role: "student" | "platform_admin"
): AuthenticatedContext {
  return {
    userId: id,
    email: `${id}@nexorium.in`,
    profile: {
      id,
      email: `${id}@nexorium.in`,
      fullName: id,
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: id, role, collegeId: null }],
    activeRoles: [role],
    partnerCollegeId: null,
  };
}

const sampleCert: CertificateDTO = {
  id: "cert-1",
  studentId: "student-1",
  courseId: "course-1",
  enrollmentId: "enr-1",
  certificateNumber: "NX-2026-ABCD1234",
  verificationCode: "0123456789abcdef0123456789abcdef",
  status: "issued",
  revocationReason: null,
  issuedAt: new Date().toISOString(),
  revokedAt: null,
};

function makeRepo(overrides: Partial<CertificatesRepository> = {}): CertificatesRepository {
  return {
    getCourseInfo: async () => ({
      id: "course-1",
      instructorId: "inst-1",
      requiresVerifiedStudent: true,
    }),
    getEnrollment: async () => ({
      id: "enr-1",
      status: "completed",
      progressPercent: 100,
    }),
    getStudentVerificationStatus: async () => "verified",
    getExistingCertificate: async () => null,
    getCertificateById: async () => sampleCert,
    createCertificate: async (p) => ({
      ...sampleCert,
      certificateNumber: p.certificateNumber,
      verificationCode: p.verificationCode,
    }),
    revokeCertificate: async (_id, reason) => ({
      ...sampleCert,
      status: "revoked",
      revocationReason: reason,
      revokedAt: new Date().toISOString(),
    }),
    listStudentCertificates: async () => [sampleCert],
    verifyPublicByCode: async () => null,
    ...overrides,
  };
}

describe("certificates.service", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

  it("blocks certificate issuance when course is not 100% completed", async () => {
    await expect(
      issueCourseCertificate(makeContext("student-1", "student"), "student-1", "course-1", meta, {
        repo: makeRepo({
          getEnrollment: async () => ({
            id: "enr-1",
            status: "active",
            progressPercent: 80,
          }),
        }),
        rateLimiter: new InMemoryRateLimiter(),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 422, code: "UNPROCESSABLE_ENTITY" });
  });

  it("blocks certificate issuance when student is unverified and course requires verification", async () => {
    await expect(
      issueCourseCertificate(makeContext("student-1", "student"), "student-1", "course-1", meta, {
        repo: makeRepo({ getStudentVerificationStatus: async () => "pending_review" }),
        rateLimiter: new InMemoryRateLimiter(),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("issues certificate idempotently when already issued", async () => {
    const createSpy = vi.fn();
    const existing = await issueCourseCertificate(
      makeContext("student-1", "student"),
      "student-1",
      "course-1",
      meta,
      {
        repo: makeRepo({
          getExistingCertificate: async () => sampleCert,
          createCertificate: createSpy,
        }),
        rateLimiter: new InMemoryRateLimiter(),
        audit: vi.fn(),
      }
    );

    expect(existing.id).toBe(sampleCert.id);
    expect(createSpy).not.toHaveBeenCalled();
  });

  it("allows platform_admin to revoke a certificate and writes audit log", async () => {
    const audit = vi.fn();
    const revoked = await revokeCertificate(
      makeContext("admin-1", "platform_admin"),
      "cert-1",
      "Academic integrity violation",
      meta,
      {
        repo: makeRepo(),
        rateLimiter: new InMemoryRateLimiter(),
        audit,
        notificationDeps: createNotificationTestDeps().deps,
      }
    );

    expect(revoked.status).toBe("revoked");
    expect(revoked.revocationReason).toBe("Academic integrity violation");
    expect(audit).toHaveBeenCalledOnce();
  });
});
