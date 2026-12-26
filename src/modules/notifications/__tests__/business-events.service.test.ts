import { describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type { NotificationEvent } from "../services/notification-content";
import {
  collectBoundedRecipients,
  emitEventSafely,
  type BusinessEventProducerDeps,
} from "../events";
import { enrollInFreeCourse } from "@/modules/enrollments/services/enrollments.service";
import { handleRazorpayWebhook, verifyCheckoutPayment } from "@/modules/payments/services/payments.service";
import {
  createAssignment,
  gradeSubmission,
  submitAssignment,
} from "@/modules/assessments/services/assessments.service";
import {
  issueCourseCertificate,
  revokeCertificate,
} from "@/modules/certificates/services/certificates.service";
import {
  reviewCollegeAdditionRequest,
  submitCollegeAdditionRequest,
} from "@/modules/colleges/services/colleges.service";
import {
  reviewStudentVerification,
  saveStudentAcademics,
} from "@/modules/students/services/students.service";
import { updateCourse } from "@/modules/courses/services/courses.service";
import {
  applyToOpportunity,
  updateApplicationStatus,
} from "@/modules/internships/services/internships.service";
import {
  createMilestone,
  joinProjectTeam,
  reviewMilestone,
  submitMilestoneWork,
} from "@/modules/projects/services/projects.service";

const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };
const noopAudit = vi.fn(async () => undefined);

function makeActor(
  userId: string,
  roles: AuthenticatedContext["activeRoles"],
  partnerCollegeId: string | null = null
): AuthenticatedContext {
  return {
    userId,
    email: `${userId}@example.invalid`,
    profile: {
      id: userId,
      fullName: "Test User",
      email: `${userId}@example.invalid`,
      mobile: null,
      avatarUrl: null,
      accountStatus: "active",
      isActive: true,
      createdAt: "2026-12-01T00:00:00.000Z",
    },
    activeRoles: roles,
    partnerCollegeId,
  } as unknown as AuthenticatedContext;
}

function makeCapture() {
  const captured: NotificationEvent[] = [];
  const deps: BusinessEventProducerDeps = {
    enqueue: vi.fn(async (events: NotificationEvent[]) => {
      captured.push(...events);
      const inserted = events.reduce(
        (sum: number, e: NotificationEvent) =>
          sum + new Set(e.recipientIds).size * new Set(e.channels).size,
        0
      );
      return { inserted, deduplicated: 0 };
    }),
    listRecipientsByRole: vi.fn(async () => [adminId]),
    listCourseEnrolledStudentIds: vi.fn(async () => [studentId]),
    getProfileName: vi.fn(async () => "Test Learner"),
    getCourseTitle: vi.fn(async () => "Systems Engineering"),
    getOpportunityTitle: vi.fn(async () => "Backend Intern"),
    listProjectMemberIds: vi.fn(async () => [studentId]),
  };
  return { captured, deps };
}

const studentId = randomUUID();
const instructorId = randomUUID();
const adminId = randomUUID();
const partnerId = randomUUID();
const mentorId = randomUUID();
const courseId = randomUUID();
const collegeId = randomUUID();
const enrollmentId = randomUUID();
const orderId = randomUUID();
const txId = randomUUID();

describe("P2-T07-F1-C2 business event integrations", () => {
  it("EVT-011 enrollInFreeCourse emits once on creation and never on repeat", async () => {
    const { captured, deps } = makeCapture();
    const repo = {
      getCourseGateInfo: vi.fn(async () => ({
        id: courseId,
        status: "published",
        pricePaise: 0,
        requiresVerifiedStudent: false,
      })),
      getStudentVerificationStatus: vi.fn(async () => "verified"),
      getEnrollment: vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: enrollmentId, status: "active" }),
      createEnrollment: vi.fn(async () => ({
        id: enrollmentId,
        studentId,
        courseId,
        status: "active",
        progressPercent: 0,
        enrolledAt: "2026-12-01T00:00:00.000Z",
        completedAt: null,
      })),
    };
    const serviceDeps = { repo: repo as never, audit: noopAudit, notificationDeps: deps };
    await enrollInFreeCourse(makeActor(studentId, ["student"]), courseId, meta, serviceDeps);
    await enrollInFreeCourse(makeActor(studentId, ["student"]), courseId, meta, serviceDeps);
    expect(captured).toHaveLength(1);
    expect(captured[0]).toMatchObject({
      eventType: "enrollment.activated",
      occurrenceId: `${enrollmentId}.free`,
      recipientIds: [studentId],
      channels: ["in_app", "email"],
    });
  });

  it("EVT-012/015/016/017 payments enforce authoritative settlement and guard duplicates/late failures", async () => {
    const { captured, deps } = makeCapture();
    const body = (event: string, payId: string) =>
      JSON.stringify({
        event,
        payload: {
          payment: {
            entity: { id: payId, order_id: "order_123", amount: 99900, currency: "INR" },
          },
        },
      });
    const gateway = {
      verifyWebhookSignature: () => true,
      verifyCheckoutSignature: () => true,
    };
    const processWebhookEvent = vi
      .fn()
      // 1. authoritative settled
      .mockResolvedValueOnce({
        outcome: "settled",
        orderId,
        studentId,
        courseId,
        orderStatus: "paid",
        transactionId: txId,
        existingTransactionId: null,
        reconciliationReason: null,
        enrollmentId,
        enrollmentStatus: "active",
        alreadyProcessed: false,
      })
      // 2. duplicate replay
      .mockResolvedValueOnce({
        outcome: "already_processed",
        orderId,
        studentId,
        courseId,
        orderStatus: "paid",
        transactionId: txId,
        existingTransactionId: null,
        reconciliationReason: null,
        enrollmentId,
        enrollmentStatus: "active",
        alreadyProcessed: true,
      })
      // 3. late payment.failed on already-paid order (must NOT notify failure!)
      .mockResolvedValueOnce({
        outcome: "failed_recorded",
        orderId,
        studentId,
        courseId,
        orderStatus: "paid",
        transactionId: randomUUID(),
        existingTransactionId: null,
        reconciliationReason: null,
        enrollmentId,
        enrollmentStatus: "active",
        alreadyProcessed: false,
      })
      // 4. genuine payment.failed on created->failed order
      .mockResolvedValueOnce({
        outcome: "failed_recorded",
        orderId,
        studentId,
        courseId,
        orderStatus: "failed",
        transactionId: randomUUID(),
        existingTransactionId: null,
        reconciliationReason: null,
        enrollmentId: null,
        enrollmentStatus: null,
        alreadyProcessed: false,
      })
      // 5. second capture reconciliation required (admins only!)
      .mockResolvedValueOnce({
        outcome: "reconciliation_required",
        orderId,
        studentId,
        courseId,
        orderStatus: "paid",
        transactionId: randomUUID(),
        existingTransactionId: txId,
        reconciliationReason: "distinct_capture_on_paid_order",
        enrollmentId,
        enrollmentStatus: "active",
        alreadyProcessed: false,
      });

    const repo = {
      processWebhookEvent,
      getOrderByGatewayOrderId: vi.fn(async () => ({
        id: orderId,
        studentId,
        courseId,
        gatewayOrderId: "order_123",
        status: "created",
        amountPaise: 99900,
        currency: "INR",
      })),
      getEnrollmentStatus: vi.fn(async () => null),
      listOrderTransactions: vi.fn(async () => []),
    };
    const serviceDeps = {
      repo: repo as never,
      gateway: gateway as never,
      audit: noopAudit,
      notificationDeps: deps,
    };

    // Checkout verify callback alone must NEVER emit success!
    await verifyCheckoutPayment(
      makeActor(studentId, ["student"]),
      { gatewayOrderId: "order_123", gatewayPaymentId: "pay_1", razorpaySignature: "sig" },
      meta,
      serviceDeps
    );
    expect(captured).toHaveLength(0);

    await handleRazorpayWebhook(body("payment.captured", "pay_1"), "sig", meta, serviceDeps);
    await handleRazorpayWebhook(body("payment.captured", "pay_1"), "sig", meta, serviceDeps);
    await handleRazorpayWebhook(body("payment.failed", "pay_late"), "sig", meta, serviceDeps);
    await handleRazorpayWebhook(body("payment.failed", "pay_fail"), "sig", meta, serviceDeps);
    await handleRazorpayWebhook(body("payment.captured", "pay_2"), "sig", meta, serviceDeps);

    expect(captured.map((e) => e.eventType)).toEqual([
      "payment.captured.settled",
      "enrollment.activated",
      "payment.failed",
      "payment.reconciliation_required",
    ]);
    expect(captured[3]!.recipientIds).toEqual([adminId]);
    expect(captured[3]!.recipientIds).not.toContain(studentId);
  });

  it("payment settlement succeeds even if notification enqueue fails", async () => {
    const deps: BusinessEventProducerDeps = {
      enqueue: vi.fn(async () => {
        throw new Error("OUTBOX_DOWN");
      }),
      getProfileName: vi.fn(async () => "Learner"),
      getCourseTitle: vi.fn(async () => "Course"),
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const result = await handleRazorpayWebhook(
        JSON.stringify({
          event: "payment.captured",
          payload: { payment: { entity: { id: "pay_ok", order_id: "order_ok", amount: 50000, currency: "INR" } } },
        }),
        "sig",
        meta,
        {
          repo: {
            processWebhookEvent: vi.fn(async () => ({
              outcome: "settled",
              orderId,
              studentId,
              courseId,
              orderStatus: "paid",
              transactionId: txId,
              existingTransactionId: null,
              reconciliationReason: null,
              enrollmentId,
              enrollmentStatus: "active",
              alreadyProcessed: false,
            })),
          } as never,
          gateway: { verifyWebhookSignature: () => true } as never,
          audit: noopAudit,
          notificationDeps: deps,
        }
      );
      expect(result).toEqual({ processed: true, alreadyProcessed: false, eventType: "payment.captured" });
      expect(warn).toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it("EVT-018/019/020/021 assignments emit on publish, submit, grade, resubmission; none on stale conflict", async () => {
    const { captured, deps } = makeCapture();
    const assignmentId = randomUUID();
    const submissionId = randomUUID();
    const repo = {
      getCourseOwnershipInfo: vi.fn(async () => ({ id: courseId, instructorId })),
      createAssignment: vi.fn(async () => ({
        id: assignmentId,
        courseId,
        title: "Week 1 Lab",
        instructions: "Build API",
        dueAt: "2027-01-01T00:00:00.000Z",
        maxScore: 100,
        allowFileUpload: true,
      })),
      getAssignmentById: vi.fn(async () => ({
        id: assignmentId,
        courseId,
        title: "Week 1 Lab",
        instructions: "Build API",
        dueAt: "2027-01-01T00:00:00.000Z",
        maxScore: 100,
        allowFileUpload: true,
      })),
      isStudentEnrolled: vi.fn(async () => true),
      getSubmission: vi.fn(async () => null),
      upsertSubmission: vi.fn(async () => ({
        id: submissionId,
        assignmentId,
        studentId,
        submissionText: "My work",
        fileStoragePath: null,
        status: "submitted",
        score: null,
        feedback: null,
        submittedAt: "2026-12-26T10:00:00.123456Z",
        gradedAt: null,
      })),
      getSubmissionById: vi.fn(async () => ({
        id: submissionId,
        assignmentId,
        studentId,
        status: "submitted",
        submittedAt: "2026-12-26T10:00:00.123456Z",
      })),
      gradeSubmission: vi
        .fn()
        // Stale conflict
        .mockResolvedValueOnce(null)
        // Resubmission requested
        .mockResolvedValueOnce({
          id: submissionId,
          status: "resubmission_requested",
          score: null,
          gradedAt: "2026-12-26T11:00:00.000000Z",
        })
        // Final grade
        .mockResolvedValueOnce({
          id: submissionId,
          status: "graded",
          score: 88,
          gradedAt: "2026-12-26T12:00:00.000000Z",
        }),
    };
    const serviceDeps = {
      repo: repo as never,
      audit: noopAudit,
      now: () => new Date("2026-12-26T10:00:00.000Z"),
      notificationDeps: deps,
    };

    await createAssignment(
      makeActor(instructorId, ["instructor"]),
      courseId,
      { title: "Week 1 Lab", instructions: "Build API", dueAt: "2027-01-01T00:00:00.000Z", maxScore: 100, allowFileUpload: true },
      meta,
      serviceDeps
    );
    await submitAssignment(
      makeActor(studentId, ["student"]),
      assignmentId,
      { submissionText: "My work" },
      meta,
      null,
      serviceDeps
    );
    await expect(
      gradeSubmission(
        makeActor(instructorId, ["instructor"]),
        submissionId,
        { status: "graded", score: 90, feedback: "Good" },
        meta,
        serviceDeps
      )
    ).rejects.toThrow();
    await gradeSubmission(
      makeActor(instructorId, ["instructor"]),
      submissionId,
      { status: "resubmission_requested", feedback: "Add tests" },
      meta,
      serviceDeps
    );
    await gradeSubmission(
      makeActor(instructorId, ["instructor"]),
      submissionId,
      { status: "graded", score: 88, feedback: "Solid" },
      meta,
      serviceDeps
    );

    expect(captured.map((e) => e.eventType)).toEqual([
      "assignment.published",
      "assignment.submitted",
      "assignment.resubmission_requested",
      "assignment.graded",
    ]);
    expect(captured[1]!.recipientIds).toEqual([instructorId]);
    expect(captured[3]!.channels).toEqual(["in_app", "email"]);
  });

  it("EVT-022/023 certificates emit on new issue and revoke only", async () => {
    const { captured, deps } = makeCapture();
    const certId = randomUUID();
    const repo = {
      getCourseInfo: vi.fn(async () => ({ id: courseId, instructorId, requiresVerifiedStudent: false })),
      getEnrollment: vi.fn(async () => ({ id: enrollmentId, status: "completed", progressPercent: 100 })),
      getExistingCertificate: vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: certId, status: "issued" }),
      createCertificate: vi.fn(async () => ({
        id: certId,
        studentId,
        courseId,
        enrollmentId,
        certificateNumber: "NX-2026-ABCD1234",
        verificationCode: "abc123def456",
        status: "issued",
      })),
      getCertificateById: vi
        .fn()
        .mockResolvedValueOnce({ id: certId, studentId, certificateNumber: "NX-2026-ABCD1234", status: "issued" })
        .mockResolvedValueOnce({ id: certId, studentId, certificateNumber: "NX-2026-ABCD1234", status: "revoked" }),
      revokeCertificate: vi.fn(async () => ({ id: certId, status: "revoked" })),
    };
    const serviceDeps = {
      repo: repo as never,
      rateLimiter: { check: async () => ({ allowed: true, remaining: 10, limit: 10, resetAtMs: 0 }) },
      audit: noopAudit,
      notificationDeps: deps,
    };

    await issueCourseCertificate(makeActor(studentId, ["student"]), studentId, courseId, meta, serviceDeps);
    await issueCourseCertificate(makeActor(studentId, ["student"]), studentId, courseId, meta, serviceDeps);
    await revokeCertificate(makeActor(adminId, ["platform_admin"]), certId, "Policy breach", meta, serviceDeps);
    await revokeCertificate(makeActor(adminId, ["platform_admin"]), certId, "Policy breach", meta, serviceDeps);

    expect(captured.map((e) => e.eventType)).toEqual(["certificate.issued", "certificate.status_changed"]);
  });

  it("EVT-004/005/006/008/009/010/013/024/025/026/028/029/031/032/033/034 wire cleanly", async () => {
    const { captured, deps } = makeCapture();
    const studentProfileId = randomUUID();
    const requestId = randomUUID();
    const oppId = randomUUID();
    const appId = randomUUID();
    const projectId = randomUUID();
    const milestoneId = randomUUID();

    // Student verification submitted + approved
    await saveStudentAcademics(
      studentId,
      "s@nonpartner.edu",
      {
        registrationCategory: "non_partner_college",
        collegeId,
        state: "Karnataka",
        district: "Bengaluru",
        universityName: "VTU",
        degree: "B.E.",
        courseName: "CS",
        department: "CSE",
        academicYear: 2026,
        semester: 6,
        rollNumber: "1RV22CS001",
      },
      meta,
      {
        studentsRepo: {
          getByUserId: vi.fn(async () => null),
          upsertProfile: vi.fn(async (p) => ({ id: studentProfileId, resubmissionCount: 0, ...p })),
        } as never,
        collegesRepo: {
          getCollegeById: vi.fn(async () => ({ id: collegeId, name: "ABC College", isActive: true, isPartner: false, allowedEmailDomains: [] })),
        } as never,
        rateLimiter: { check: async () => ({ allowed: true, remaining: 5, limit: 5, resetAtMs: 0 }) },
        audit: noopAudit,
        notificationDeps: deps,
      }
    );

    await reviewStudentVerification(
      makeActor(adminId, ["platform_admin"]),
      studentId,
      { decision: "verified" },
      meta,
      {
        studentsRepo: {
          getByUserId: vi.fn(async () => ({ id: studentProfileId, collegeId, verificationStatus: "pending_review", verificationMethod: null, resubmissionCount: 0 })),
          updateVerificationDecision: vi.fn(async () => ({ id: studentProfileId, verificationStatus: "verified", resubmissionCount: 0 })),
        } as never,
        collegesRepo: {} as never,
        rateLimiter: { check: async () => ({ allowed: true, remaining: 5, limit: 5, resetAtMs: 0 }) },
        audit: noopAudit,
        notificationDeps: deps,
      }
    );

    // College request submitted + rejected
    await submitCollegeAdditionRequest(
      studentId,
      { collegeName: "New Tech", universityName: "Uni", state: "TN", district: "Chennai", websiteUrl: "" },
      meta,
      {
        repo: {
          findMatchingCollege: vi.fn(async () => null),
          findPendingRequestDuplicate: vi.fn(async () => null),
          createAdditionRequest: vi.fn(async () => ({ id: requestId, proposedName: "New Tech", state: "TN", district: "Chennai" })),
        } as never,
        audit: noopAudit,
        notificationDeps: deps,
      }
    );
    await reviewCollegeAdditionRequest(
      makeActor(adminId, ["platform_admin"]),
      requestId,
      { decision: "rejected", isPartner: false, reviewerNotes: "Incomplete" },
      meta,
      {
        repo: {
          getAdditionRequestById: vi.fn(async () => ({ id: requestId, status: "pending", requestedBy: studentId, proposedName: "New Tech" })),
          updateAdditionRequestStatus: vi.fn(async () => ({ id: requestId, status: "rejected" })),
        } as never,
        audit: noopAudit,
        notificationDeps: deps,
      }
    );

    // Course published transition
    await updateCourse(
      makeActor(instructorId, ["instructor"]),
      courseId,
      { status: "published" },
      meta,
      {
        repo: {
          getById: vi.fn(async () => ({ id: courseId, instructorId, status: "draft", title: "Distributed Systems" })),
          updateCourse: vi.fn(async () => ({ id: courseId, instructorId, status: "published", title: "Distributed Systems" })),
        } as never,
        videoProvider: {} as never,
        audit: noopAudit,
        notificationDeps: deps,
      }
    );

    // Career application submitted (internship) + status changed (shortlisted) + unchanged skipped
    await applyToOpportunity(
      makeActor(studentId, ["student"]),
      oppId,
      "internship",
      { buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF"), mimeType: "application/pdf" },
      "Interested",
      meta,
      {
        repo: {
          getOpportunityById: vi.fn(async () => ({
            id: oppId,
            opportunityType: "internship",
            title: "Backend Intern",
            partnerId,
            status: "open",
            requireVerifiedStudent: false,
            targetCollegeId: null,
            requiredCourseId: null,
            minProgressPercent: 0,
            minAcademicYear: 1,
            allowedDegrees: [],
          })),
          getStudentEligibilityProfile: vi.fn(async () => ({ verificationStatus: "verified", collegeId, completedCourseIds: [], courseProgress: {}, academicYear: 3, degree: "B.E." })),
          getExistingApplication: vi.fn(async () => null),
          uploadResumeToStorage: vi.fn(async () => undefined),
          createApplication: vi.fn(async () => ({ id: appId })),
        } as never,
        audit: noopAudit,
        notificationDeps: deps,
      }
    );
    await updateApplicationStatus(
      makeActor(partnerId, ["partner"]),
      appId,
      "shortlisted",
      "Private note",
      meta,
      {
        repo: {
          getApplicationById: vi.fn(async () => ({ id: appId, opportunityId: oppId, studentId, status: "applied" })),
          getOpportunityById: vi.fn(async () => ({ id: oppId, opportunityType: "internship", title: "Backend Intern", partnerId })),
          updateApplicationStatus: vi.fn(async () => ({ id: appId, status: "shortlisted" })),
        } as never,
        audit: noopAudit,
        notificationDeps: deps,
      }
    );
    // Unchanged status -> no duplicate
    await updateApplicationStatus(
      makeActor(partnerId, ["partner"]),
      appId,
      "shortlisted",
      "Same status",
      meta,
      {
        repo: {
          getApplicationById: vi.fn(async () => ({ id: appId, opportunityId: oppId, studentId, status: "shortlisted" })),
          getOpportunityById: vi.fn(async () => ({ id: oppId, opportunityType: "internship", title: "Backend Intern", partnerId })),
          updateApplicationStatus: vi.fn(async () => ({ id: appId, status: "shortlisted" })),
        } as never,
        audit: noopAudit,
        notificationDeps: deps,
      }
    );

    // Projects: join, milestone create, submit, review
    const projectRepo = {
      getProjectById: vi.fn(async () => ({ id: projectId, title: "Capstone", status: "open", maxTeamSize: 4, mentorId, createdBy: mentorId })),
      getStudentVerificationStatus: vi.fn(async () => "verified"),
      listProjectMembers: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ studentId }]),
      addProjectMember: vi.fn(async () => ({ id: randomUUID(), projectId, studentId, roleInTeam: "lead" })),
      createMilestone: vi.fn(async () => ({ id: milestoneId, projectId, title: "M1", updatedAt: "2026-12-26T10:00:00.000Z" })),
      getMilestoneById: vi.fn(async () => ({ id: milestoneId, projectId, title: "M1", updatedAt: "2026-12-26T10:00:00.000Z" })),
      submitMilestoneUrl: vi.fn(async () => ({ id: milestoneId, projectId, title: "M1", updatedAt: "2026-12-26T10:05:00.000Z" })),
      reviewMilestone: vi.fn(async () => ({ id: milestoneId, projectId, title: "M1", status: "approved", updatedAt: "2026-12-26T10:10:00.000Z" })),
    };
    const projectDeps = { repo: projectRepo as never, audit: noopAudit, notificationDeps: deps };
    await joinProjectTeam(makeActor(studentId, ["student"]), projectId, meta, projectDeps);
    await createMilestone(makeActor(mentorId, ["mentor"]), projectId, { title: "M1", description: "Setup" }, projectDeps);
    await submitMilestoneWork(makeActor(studentId, ["student"]), milestoneId, "https://github.com/example/repo", projectDeps);
    await reviewMilestone(makeActor(mentorId, ["mentor"]), milestoneId, "approved", "Well done", meta, projectDeps);

    expect(captured.map((e) => e.eventType)).toEqual([
      "verification.submitted",
      "verification.approved",
      "college.request.submitted",
      "college.request.rejected",
      "course.published",
      "internship.application.submitted",
      "internship.application.status_changed",
      "project.member.joined",
      "project.milestone.created",
      "project.milestone.submitted",
      "project.milestone.reviewed",
    ]);
  });

  it("bounds multi-recipient batching to <= 100 expanded deliveries per enqueue call", async () => {
    const recipientIds = Array.from({ length: 125 }, () => randomUUID());
    const callSizes: number[] = [];
    const deps: BusinessEventProducerDeps = {
      enqueue: vi.fn(async (events) => {
        const size = events[0]!.recipientIds.length * events[0]!.channels.length;
        callSizes.push(size);
        return { inserted: size, deduplicated: 0 };
      }),
    };
    const res = await emitEventSafely(
      {
        eventType: "assignment.published",
        occurrenceId: randomUUID(),
        sourceId: randomUUID(),
        recipientIds: [...recipientIds, recipientIds[0]!],
        channels: ["in_app"],
        title: "Test",
        message: "Body",
        actionUrl: "/dashboard/courses",
      },
      deps
    );
    expect(res).toEqual({ inserted: 125, deduplicated: 0 });
    expect(callSizes).toEqual([100, 25]);
    const paged = await collectBoundedRecipients(async (limit, offset) =>
      recipientIds.slice(offset, offset + limit)
    );
    expect(paged).toHaveLength(125);
  });
});
