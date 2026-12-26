import { describe, expect, it, vi } from "vitest";
import { InMemoryRateLimiter } from "@/shared/lib/rate-limit";
import { verifyCertificateByCode } from "@/modules/certificates/services/certificates.service";
import type { CertificatesRepository } from "@/modules/certificates/repositories/certificates.repository";
import type { PublicCertificateVerificationDTO } from "@/modules/certificates/types/certificates.types";

const sampleCert: PublicCertificateVerificationDTO = {
  certificateNumber: "NX-2026-ABCD1234",
  verificationCode: "valid-code-123456",
  status: "issued",
  studentName: "Aarav Sharma",
  courseTitle: "Backend Engineering",
  issuedAt: "2026-12-01T00:00:00.000Z",
  revokedAt: null,
  revocationReason: null,
};

function makeRepo(overrides: Partial<CertificatesRepository> = {}): CertificatesRepository {
  return {
    getCourseInfo: async () => null,
    getEnrollment: async () => null,
    getStudentVerificationStatus: async () => null,
    getExistingCertificate: async () => null,
    createCertificate: async () => {
      throw new Error("unused");
    },
    getCertificateById: async () => null,
    revokeCertificate: async () => {
      throw new Error("unused");
    },
    listStudentCertificates: async () => [],
    verifyPublicByCode: async (code) => (code === sampleCert.verificationCode ? sampleCert : null),
    ...overrides,
  };
}

describe("BUG-019 certificate verification availability", () => {
  it("isolates missing-IP requests by certificate code hash so unrelated visitors do not block each other", async () => {
    const rateLimiter = new InMemoryRateLimiter();
    const deps = { repo: makeRepo(), rateLimiter, audit: vi.fn() };

    // Exhaust the bucket for code A with missing IP metadata.
    for (let i = 0; i < 60; i++) {
      await expect(verifyCertificateByCode("other-code-aaaaaa", null, deps)).rejects.toMatchObject({
        statusCode: 404,
      });
    }
    await expect(verifyCertificateByCode("other-code-aaaaaa", null, deps)).rejects.toMatchObject({
      statusCode: 429,
      code: "RATE_LIMITED",
    });

    // Legitimate visitor verifying a different certificate still succeeds.
    const verified = await verifyCertificateByCode(sampleCert.verificationCode, null, deps);
    expect(verified.certificateNumber).toBe(sampleCert.certificateNumber);
  });

  it("enforces per-IP rate limits when client IP is known", async () => {
    const rateLimiter = new InMemoryRateLimiter();
    const deps = { repo: makeRepo(), rateLimiter, audit: vi.fn() };

    for (let i = 0; i < 30; i++) {
      await verifyCertificateByCode(sampleCert.verificationCode, "203.0.113.10", deps);
    }

    await expect(
      verifyCertificateByCode(sampleCert.verificationCode, "203.0.113.10", deps)
    ).rejects.toMatchObject({ statusCode: 429, code: "RATE_LIMITED" });

    // A different IP remains unaffected.
    const otherIp = await verifyCertificateByCode(
      sampleCert.verificationCode,
      "203.0.113.11",
      deps
    );
    expect(otherIp.status).toBe("issued");
  });

  it("propagates temporary provider failures instead of disguising them as 404", async () => {
    const deps = {
      repo: makeRepo({
        verifyPublicByCode: async () => {
          throw new Error("DB connection timeout");
        },
      }),
      rateLimiter: new InMemoryRateLimiter(),
      audit: vi.fn(),
    };

    await expect(
      verifyCertificateByCode(sampleCert.verificationCode, "203.0.113.20", deps)
    ).rejects.toThrow("DB connection timeout");
  });
});
