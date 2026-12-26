import { describe, expect, it, vi } from "vitest";
import { createCoursePaymentOrder } from "@/modules/payments/services/payments.service";
import type { PaymentsRepository } from "@/modules/payments/repositories/payments.repository";
import type { PaymentGatewayProvider } from "@/shared/lib/payments/types";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type { PaymentOrderDTO } from "@/modules/payments/types/payments.types";

const student: AuthenticatedContext = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "student@nexorium.in",
  profile: {
    id: "11111111-1111-4111-8111-111111111111",
    email: "student@nexorium.in",
    fullName: "Test Learner",
    mobile: "+919876543210",
    accountStatus: "active",
    isActive: true,
  },
  roles: [{ id: "r1", userId: "11111111-1111-4111-8111-111111111111", role: "student", collegeId: null }],
  activeRoles: ["student"],
  partnerCollegeId: null,
};

const baseOrder: PaymentOrderDTO = {
  id: "22222222-2222-4222-8222-222222222222",
  studentId: student.userId,
  courseId: "33333333-3333-4333-8333-333333333333",
  amountPaise: 149900,
  currency: "INR",
  gatewayOrderId: null,
  status: "created",
  idempotencyKey: "idem-gap-key",
  receipt: "nx_rcpt_gap_1",
  gatewayStatus: "unknown",
  reservationExpiresAt: new Date(Date.now() - 60_000).toISOString(),
  lastErrorCode: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function makeRepo(overrides: Partial<PaymentsRepository> = {}): PaymentsRepository {
  return {
    getCoursePricingInfo: async () => ({
      id: baseOrder.courseId,
      title: "Backend Pro",
      pricePaise: 149900,
      status: "published",
      requiresVerifiedStudent: false,
    }),
    getStudentVerificationStatus: async () => "verified",
    hasActiveOrCompletedEnrollment: async () => false,
    getOrderByIdempotencyKey: async () => null,
    getOpenOrderForCourse: async () => null,
    createOrder: async () => baseOrder,
    reserveOrder: async () => ({
      outcome: "recovery_required",
      order: baseOrder,
      enrollmentStatus: null,
    }),
    finalizeOrderReservation: async () => ({
      outcome: "finalized",
      order: {
        ...baseOrder,
        gatewayStatus: "ready",
        gatewayOrderId: "order_recovered",
      },
    }),
    failOrderReservation: async () => undefined,
    claimOrderRecovery: async () => ({ claimed: true, order: baseOrder }),
    processWebhookEvent: async () => ({
      outcome: "already_processed",
      orderId: baseOrder.id,
      studentId: student.userId,
      courseId: baseOrder.courseId,
      orderStatus: "paid",
      transactionId: null,
      existingTransactionId: null,
      reconciliationReason: null,
      enrollmentId: null,
      enrollmentStatus: null,
      alreadyProcessed: true,
    }),
    listStudentOrders: async () => [],
    getStudentContactInfo: async () => ({
      fullName: "Test Learner",
      email: student.email,
      mobile: "+919876543210",
    }),
    getOrderByGatewayOrderId: async () => baseOrder,
    getEnrollmentStatus: async () => null,
    listOrderTransactions: async () => [],
    ...overrides,
  };
}

function makeGateway(overrides: Partial<PaymentGatewayProvider> = {}): PaymentGatewayProvider {
  return {
    providerName: "razorpay",
    getPublicKeyId: () => "rzp_test_mock",
    createOrder: vi.fn(),
    findOrderByReceipt: vi.fn().mockResolvedValue(null),
    verifyWebhookSignature: () => true,
    verifyCheckoutSignature: () => true,
    ...overrides,
  };
}

describe("BUG-007 follow-up gaps (GAP-1, GAP-2, GAP-3)", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

  it("BUG-007-GAP-1: preserves unknown state when findOrderByReceipt fails on ambiguous multiple gateway records", async () => {
    const gateway = makeGateway({
      findOrderByReceipt: vi
        .fn()
        .mockRejectedValue(new Error("Multiple gateway orders matched receipt")),
    });

    const failSpy = vi.fn();
    await expect(
      createCoursePaymentOrder(
        student,
        { courseId: baseOrder.courseId, idempotencyKey: "idem-gap-key" },
        meta,
        { repo: makeRepo({ failOrderReservation: failSpy }), gateway, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 503 });

    expect(gateway.createOrder).not.toHaveBeenCalled();
    expect(failSpy).toHaveBeenCalledWith({
      orderId: baseOrder.id,
      outcome: "unknown",
      errorCode: "recovery_lookup_failed",
    });
  });

  it("BUG-007-GAP-2: handles expired reservation recovery without issuing a duplicate createOrder call", async () => {
    const gateway = makeGateway({
      findOrderByReceipt: vi.fn().mockResolvedValue({
        gatewayOrderId: "order_late_recovered",
        amountPaise: 149900,
        currency: "INR",
        keyId: "rzp_test_mock",
        receipt: "nx_rcpt_gap_1",
      }),
    });

    const finalizeSpy = vi.fn().mockResolvedValue({
      outcome: "finalized" as const,
      order: {
        ...baseOrder,
        gatewayOrderId: "order_late_recovered",
        gatewayStatus: "ready" as const,
      },
    });

    const result = await createCoursePaymentOrder(
      student,
      { courseId: baseOrder.courseId, idempotencyKey: "idem-gap-key" },
      meta,
      { repo: makeRepo({ finalizeOrderReservation: finalizeSpy }), gateway, audit: vi.fn() }
    );

    expect(result.gatewayOrderId).toBe("order_late_recovered");
    expect(gateway.createOrder).not.toHaveBeenCalled();
    expect(finalizeSpy).toHaveBeenCalledOnce();
  });

  it("BUG-007-GAP-3: returns conflict cleanly when payment settles / user is already enrolled during concurrent retry", async () => {
    const gateway = makeGateway();

    await expect(
      createCoursePaymentOrder(
        student,
        { courseId: baseOrder.courseId, idempotencyKey: "idem-gap-key" },
        meta,
        {
          repo: makeRepo({
            reserveOrder: async () => ({
              outcome: "already_enrolled",
              order: null,
              enrollmentStatus: "active",
            }),
          }),
          gateway,
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });

    expect(gateway.createOrder).not.toHaveBeenCalled();
  });
});
