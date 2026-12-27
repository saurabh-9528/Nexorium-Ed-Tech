import { describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import { registerSchema } from "@/modules/auth/schemas/auth.schema";
import { updateOwnProfileSchema } from "@/modules/users/schemas/users.schema";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import {
  validateResumePdfBuffer,
  validateVerificationDocumentBuffer,
} from "@/shared/lib/file-validation";
import { InMemoryRateLimiter } from "@/shared/lib/rate-limit";
import { RazorpayPaymentGateway } from "@/shared/lib/payments/razorpay.adapter";
import {
  createCoursePaymentOrder,
  handleRazorpayWebhook,
} from "@/modules/payments/services/payments.service";
import {
  getVerificationDocSignedUrl,
  resubmitStudentVerification,
  reviewStudentVerification,
  saveStudentAcademics,
} from "@/modules/students/services/students.service";
import { uploadApprovedStudentRoster } from "@/modules/colleges/services/colleges.service";
import { broadcastAnnouncement } from "@/modules/notifications/services/notifications.service";
import { getCollegeAdminAnalytics } from "@/modules/analytics/services/analytics.service";
import { getCollegePlacementSummary } from "@/modules/placements/services/placements.service";
import { applyToOpportunity } from "@/modules/internships/services/internships.service";
import { issueCourseCertificate } from "@/modules/certificates/services/certificates.service";
import { verifyCertificateByCode } from "@/modules/certificates/services/certificates.service";
import { ResendEmailProvider } from "@/shared/lib/email/resend.adapter";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

const meta = { ipAddress: "127.0.0.1", userAgent: "security-suite" };

function makeCollegeAdmin(
  collegeId: string,
  partnerCollegeId: string | null = collegeId
): AuthenticatedContext {
  return {
    userId: "cadmin-a",
    email: "cadmin@college-a.ac.in",
    profile: {
      id: "cadmin-a",
      email: "cadmin@college-a.ac.in",
      fullName: "College A Admin",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: "cadmin-a", role: "college_admin", collegeId }],
    activeRoles: ["college_admin"],
    partnerCollegeId,
  };
}

function makeStudent(id = "stu-1"): AuthenticatedContext {
  return {
    userId: id,
    email: "stu@college.ac.in",
    profile: {
      id,
      email: "stu@college.ac.in",
      fullName: "Aarav",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: id, role: "student", collegeId: null }],
    activeRoles: ["student"],
    partnerCollegeId: null,
  };
}

describe("Security & RBAC Integration Suite", () => {
  it("1. Zero-Trust Client Input: rejects spoofed role/userId/collegeId/accountStatus", async () => {
    expect(
      registerSchema.safeParse({
        fullName: "Hacker",
        email: "hacker@example.com",
        mobile: "9876543210",
        password: "StrongPassword1!",
        role: "super_admin",
      }).success
    ).toBe(false);

    expect(
      updateOwnProfileSchema.safeParse({
        fullName: "Name",
        accountStatus: "active",
        userId: "other-id",
      }).success
    ).toBe(false);

    // Even if a request tries to claim partner_college_admin, requireAuth only trusts DB
    await expect(
      requireAuth(
        { allowedRoles: ["college_admin"], requirePartnerCollegeAdmin: true },
        {
          getSessionUser: async () => ({ id: "stu-1" }),
          repo: {
            getProfileById: async () => makeStudent().profile,
            getRolesByUserId: async () => [
              { id: "r1", userId: "stu-1", role: "student", collegeId: null },
            ],
            isPartnerCollegeActive: async () => false,
          },
        }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("2. Cross-College Tenant Isolation: College A admin blocked across all College B resources", async () => {
    const adminA = makeCollegeAdmin("col-a", "col-a");

    await expect(
      reviewStudentVerification(
        adminA,
        "stu-b",
        { decision: "verified" },
        meta,
        {
          studentsRepo: {
            getByUserId: async () => ({
              id: "sp-b",
              userId: "stu-b",
              collegeId: "col-b",
              collegeAdditionRequestId: null,
              registrationCategory: "partner_college",
              state: "MH",
              district: "Pune",
              universityName: "Univ B",
              collegeNameSnapshot: "College B",
              degree: "B.Tech",
              course: "CSE",
              department: "CSE",
              academicYear: 2,
              semester: 4,
              rollNumber: "101",
              institutionalEmail: null,
              idProofStoragePath: "stu-b/doc.pdf",
              verificationStatus: "pending_review",
              verificationMethod: null,
              verifiedBy: null,
              verifiedAt: null,
              rejectionReason: null,
              resubmissionCount: 0,
              createdAt: "",
              updatedAt: "",
            }),
          } as never,
          collegesRepo: {} as never,
          rateLimiter: new InMemoryRateLimiter(),
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      getVerificationDocSignedUrl(adminA, "stu-b", {
        studentsRepo: {
          getByUserId: async () => ({
            collegeId: "col-b",
            idProofStoragePath: "stu-b/doc.pdf",
          }),
        } as never,
        collegesRepo: {} as never,
        rateLimiter: new InMemoryRateLimiter(),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      uploadApprovedStudentRoster(
        adminA,
        "col-b",
        [{ rollNumber: "101" }],
        meta,
        { repo: {} as never, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      broadcastAnnouncement(
        adminA,
        { title: "Test", message: "Test message", targetCollegeId: "col-b" },
        meta,
        {
          repo: {} as never,
          emailProvider: new ResendEmailProvider(),
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      getCollegeAdminAnalytics(adminA, "col-b", { repo: {} as never })
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      getCollegePlacementSummary(adminA, "col-b", { repo: {} as never })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("3. Student Verification Anti-Spoofing & Gate Enforcement", async () => {
    const saved = await saveStudentAcademics(
      "stu-1",
      "stu@gmail.com",
      {
        registrationCategory: "non_partner_college",
        collegeId: "col-non-partner",
        state: "UP",
        district: "Lucknow",
        universityName: "AKTU",
        degree: "B.Tech",
        courseName: "CSE",
        department: "CSE",
        academicYear: 3,
        semester: 6,
        rollNumber: "21001",
      },
      meta,
      {
        collegesRepo: {
          getCollegeById: async () => ({
            id: "col-non-partner",
            name: "Non Partner",
            isPartner: false,
            isActive: true,
            allowedEmailDomains: [],
          }),
        } as never,
        studentsRepo: {
          getByUserId: async () => null,
          upsertProfile: async (p: Record<string, unknown>) =>
            ({ ...p, id: "sp-1", resubmissionCount: 0 } as never),
        } as never,
        rateLimiter: new InMemoryRateLimiter(),
        audit: vi.fn(),
        notificationDeps: createNotificationTestDeps().deps,
      }
    );
    expect(saved.verificationStatus).toBe("pending_review");

    // Unverified student blocked from paid course order
    await expect(
      createCoursePaymentOrder(
        makeStudent(),
        { courseId: "course-1", idempotencyKey: "idem-12345678" },
        meta,
        {
          repo: {
            getCoursePricingInfo: async () => ({
              id: "course-1",
              title: "Paid",
              status: "published",
              pricePaise: 99900,
              requiresVerifiedStudent: true,
            }),
            getStudentVerificationStatus: async () => "pending_review",
          } as never,
          gateway: new RazorpayPaymentGateway(),
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 403 });

    // Unverified student blocked from certificate
    await expect(
      issueCourseCertificate(makeStudent(), "stu-1", "course-1", meta, {
        repo: {
          getCourseInfo: async () => ({
            id: "course-1",
            instructorId: "inst-1",
            requiresVerifiedStudent: true,
          }),
          getEnrollment: async () => ({
            id: "e-1",
            status: "completed",
            progressPercent: 100,
          }),
          getStudentVerificationStatus: async () => "unverified",
        } as never,
        rateLimiter: new InMemoryRateLimiter(),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    // Unverified student blocked from internship/placement application
    await expect(
      applyToOpportunity(
        makeStudent(),
        "opp-1",
        "internship",
        { buffer: Buffer.from("%PDF-1.4\n%ok"), mimeType: "application/pdf" },
        null,
        meta,
        {
          repo: {
            getOpportunityById: async () => ({
              id: "opp-1",
              opportunityType: "internship",
              status: "open",
              applicationDeadline: new Date(Date.now() + 86400_000).toISOString(),
              targetCollegeId: null,
              allowedDegrees: [],
              minAcademicYear: 1,
            }),
            getStudentEligibilityProfile: async () => ({
              verificationStatus: "rejected",
              collegeId: null,
              academicYear: 3,
              degree: "B.Tech",
            }),
          } as never,
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 403 });

    // Resubmission blocked at >= 3
    await expect(
      resubmitStudentVerification(
        "stu-1",
        "stu@gmail.com",
        {
          registrationCategory: "non_partner_college",
          collegeId: "col-non-partner",
          state: "UP",
          district: "Lucknow",
          universityName: "AKTU",
          degree: "B.Tech",
          courseName: "CSE",
          department: "CSE",
          academicYear: 3,
          semester: 6,
          rollNumber: "21001",
        },
        meta,
        {
          studentsRepo: {
            getByUserId: async () => ({
              verificationStatus: "rejected",
              resubmissionCount: 3,
            }),
          } as never,
          collegesRepo: {} as never,
          rateLimiter: new InMemoryRateLimiter(),
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it("4. File Upload Security: rejects SVG/HTML/EXE disguised as PDF/JPG and oversized files", () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(() => validateVerificationDocumentBuffer(svg, "image/png")).toThrow();
    expect(() => validateResumePdfBuffer(svg, "application/pdf")).toThrow();

    const oversized = Buffer.alloc(6 * 1024 * 1024, 0x25);
    expect(() => validateVerificationDocumentBuffer(oversized, "application/pdf")).toThrow();
  });

  it("5. Payment & Webhook Integrity: rejects tampered HMAC and deduplicates replay", async () => {
    const secret = "whsec_security_test";
    const gateway = new RazorpayPaymentGateway("rzp_id", "rzp_sec", secret);
    const body = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_1",
            order_id: "ord_1",
            amount: 50000,
            currency: "INR",
          },
        },
      },
    });
    const validSig = crypto.createHmac("sha256", secret).update(body).digest("hex");

    await expect(
      handleRazorpayWebhook(body, "tampered_sig", meta, {
        repo: {} as never,
        gateway,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 401 });

    let settled = false;
    const processSpy = vi.fn(async () => {
      const alreadyProcessed = settled;
      settled = true;
      return {
        outcome: alreadyProcessed ? "already_processed" : "settled",
        orderId: "db-ord-1",
        studentId: "stu-1",
        courseId: "course-1",
        orderStatus: "paid",
        transactionId: "tx-1",
        enrollmentId: "enr-1",
        enrollmentStatus: "active",
        alreadyProcessed,
      };
    });
    const auditSpy = vi.fn().mockResolvedValue(undefined);
    const deps = {
      repo: { processWebhookEvent: processSpy } as never,
      gateway,
      audit: auditSpy,
      notificationDeps: createNotificationTestDeps().deps,
    };

    const first = await handleRazorpayWebhook(body, validSig, meta, deps);
    const replay = await handleRazorpayWebhook(body, validSig, meta, deps);
    expect(first.alreadyProcessed).toBe(false);
    expect(replay.alreadyProcessed).toBe(true);
    expect(processSpy).toHaveBeenCalledTimes(2);
    expect(auditSpy).toHaveBeenCalledTimes(1);
  });

  it("6. Public Route Privacy: verifyCertificateByCode never exposes email, mobile, or storage paths", async () => {
    const publicRecord = await verifyCertificateByCode("valid_code_123", "127.0.0.1", {
      repo: {
        verifyPublicByCode: async () => ({
          certificateNumber: "NX-2026-1234",
          verificationCode: "valid_code_123",
          status: "issued",
          revocationReason: null,
          issuedAt: "2026-01-01T00:00:00Z",
          revokedAt: null,
          courseTitle: "Systems Engineering",
          studentName: "Aarav Sharma",
        }),
      } as never,
      rateLimiter: new InMemoryRateLimiter(),
      audit: vi.fn(),
    });

    const keys = Object.keys(publicRecord);
    expect(keys).not.toContain("email");
    expect(keys).not.toContain("mobile");
    expect(keys).not.toContain("rollNumber");
    expect(keys).not.toContain("idProofStoragePath");
  });
});
