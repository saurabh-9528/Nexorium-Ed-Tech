import { describe, expect, it, vi } from "vitest";
import { createCoursePaymentOrder } from "@/modules/payments/services/payments.service";
import type { PaymentsRepository } from "@/modules/payments/repositories/payments.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import { GatewayOrderError, type PaymentGatewayProvider } from "@/shared/lib/payments/types";
import type { PaymentOrderDTO } from "@/modules/payments/types/payments.types";

const COURSE_ID = "11111111-1111-4111-8111-111111111111";
const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

const student: AuthenticatedContext = {
  userId: "student-1",
  email: "student@nexorium.in",
  profile: {
    id: "student-1",
    email: "student@nexorium.in",
    fullName: "Aarav Sharma",
    mobile: "+919876543210",
    accountStatus: "active",
    isActive: true,
  },
  roles: [{ id: "r1", userId: "student-1", role: "student", collegeId: null }],
  activeRoles: ["student"],
  partnerCollegeId: null,
};

const reservedOrder: PaymentOrderDTO = {
  id: "ord-uuid-1",
  studentId: "student-1",
  courseId: COURSE_ID,
  amountPaise: 199900,
  currency: "INR",
  idempotencyKey: "idem-key-12345678",
  gatewayOrderId: null,
  status: "created",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  receipt: "nx_0123456789abcdef0123456789abcdef",
  gatewayStatus: "reserving",
};

function makeCoordinatedRepo(overrides: Partial<PaymentsRepository> = {}): PaymentsRepository {
  return {
    getCoursePricingInfo: async () => ({
      id: COURSE_ID,
      title: "System Design Basics",
      status: "published",
      pricePaise: 199900,
      requiresVerifiedStudent: false,
    }),
    getStudentVerificationStatus: async () => "verified",
    hasActiveOrCompletedEnrollment: async () => false,
    getOrderByIdempotencyKey: async () => null,
    getOpenOrderForCourse: async () => null,
    createOrder: vi.fn(),
    reserveOrder: vi.fn(async () => ({ outcome: "reserved" as const, order: reservedOrder, enrollmentStatus: null })),
    finalizeOrderReservation: vi.fn(async () => ({
      outcome: "finalized" as const,
      order: { ...reservedOrder, gatewayOrderId: "order_rzp_001", gatewayStatus: "ready" as const },
    })),
    failOrderReservation: vi.fn(async () => undefined),
    claimOrderRecovery: vi.fn(async () => ({ claimed: true, order: reservedOrder })),
    processWebhookEvent: vi.fn(),
    listStudentOrders: async () => [],
    getStudentContactInfo: async () => ({ fullName: "Aarav Sharma", email: "student@nexorium.in", mobile: "+919876543210" }),
    getOrderByGatewayOrderId: async () => null,
    getEnrollmentStatus: async () => null,
    listOrderTransactions: async () => [],
    ...overrides,
  };
}

function makeGateway(overrides: Partial<PaymentGatewayProvider> = {}): PaymentGatewayProvider {
  return {
    providerName: "razorpay",
    getPublicKeyId: () => "rzp_test_key123",
    createOrder: vi.fn(async () => ({
      gatewayOrderId: "order_rzp_001",
      amountPaise: 199900,
      currency: "INR",
      keyId: "rzp_test_key123",
      receipt: reservedOrder.receipt,
    })),
    findOrderByReceipt: vi.fn(async () => null),
    verifyWebhookSignature: () => true,
    verifyCheckoutSignature: () => true,
    ...overrides,
  };
}

describe("BUG-007 createCoursePaymentOrder coordination & recovery", () => {
  it("TC-001: reserves, creates gateway order with deterministic receipt, and finalizes", async () => {
    const repo = makeCoordinatedRepo();
    const gateway = makeGateway();
    const audit = vi.fn().mockResolvedValue(undefined);

    const session = await createCoursePaymentOrder(
      student,
      { courseId: COURSE_ID, idempotencyKey: "idem-key-12345678" },
      meta,
      { repo, gateway, audit }
    );

    expect(gateway.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ receipt: reservedOrder.receipt, amountPaise: 199900, currency: "INR" })
    );
    expect(repo.finalizeOrderReservation).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: reservedOrder.id, gatewayOrderId: "order_rzp_001" })
    );
    expect(session.gatewayOrderId).toBe("order_rzp_001");
    expect(audit).toHaveBeenCalledTimes(1);
  });

  it("TC-013: definite gateway rejection marks reservation failed_definite and returns 502", async () => {
    const repo = makeCoordinatedRepo();
    const gateway = makeGateway({
      createOrder: async () => {
        throw new GatewayOrderError("bad request", true, "gateway_http_400");
      },
    });

    await expect(
      createCoursePaymentOrder(student, { courseId: COURSE_ID, idempotencyKey: "idem-key-12345678" }, meta, {
        repo,
        gateway,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 502 });

    expect(repo.failOrderReservation).toHaveBeenCalledWith({
      orderId: reservedOrder.id,
      outcome: "failed_definite",
      errorCode: "gateway_http_400",
    });
  });

  it("TC-014: gateway timeout marks reservation unknown and returns 503", async () => {
    const repo = makeCoordinatedRepo();
    const gateway = makeGateway({
      createOrder: async () => {
        throw new GatewayOrderError("timed out", false, "gateway_timeout");
      },
    });

    await expect(
      createCoursePaymentOrder(student, { courseId: COURSE_ID, idempotencyKey: "idem-key-12345678" }, meta, {
        repo,
        gateway,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 503 });

    expect(repo.failOrderReservation).toHaveBeenCalledWith({
      orderId: reservedOrder.id,
      outcome: "unknown",
      errorCode: "gateway_timeout",
    });
  });

  it("TC-015: local finalize failure after gateway success marks unknown instead of duplicating", async () => {
    const repo = makeCoordinatedRepo({
      finalizeOrderReservation: vi.fn(async () => {
        throw new Error("db write dropped");
      }),
    });
    const gateway = makeGateway();

    await expect(
      createCoursePaymentOrder(student, { courseId: COURSE_ID, idempotencyKey: "idem-key-12345678" }, meta, {
        repo,
        gateway,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 503 });

    expect(repo.failOrderReservation).toHaveBeenCalledWith({
      orderId: reservedOrder.id,
      outcome: "unknown",
      errorCode: "persistence_failed",
    });
  });

  it("TC-016/TC-017: recovery_required finds existing provider order by receipt and finalizes without creating a duplicate", async () => {
    const repo = makeCoordinatedRepo({
      reserveOrder: vi.fn(async () => ({
        outcome: "recovery_required" as const,
        order: { ...reservedOrder, gatewayStatus: "unknown" as const },
        enrollmentStatus: null,
      })),
    });
    const gateway = makeGateway({
      findOrderByReceipt: vi.fn(async () => ({
        gatewayOrderId: "order_recovered_9",
        amountPaise: 199900,
        currency: "INR",
        keyId: "rzp_test_key123",
        receipt: reservedOrder.receipt,
      })),
    });

    const session = await createCoursePaymentOrder(
      student,
      { courseId: COURSE_ID, idempotencyKey: "idem-key-12345678" },
      meta,
      { repo, gateway, audit: vi.fn() }
    );

    expect(gateway.createOrder).not.toHaveBeenCalled();
    expect(gateway.findOrderByReceipt).toHaveBeenCalledWith(reservedOrder.receipt);
    expect(repo.finalizeOrderReservation).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: reservedOrder.id, gatewayOrderId: "order_recovered_9" })
    );
    expect(session.gatewayOrderId).toBe("order_rzp_001");
  });

  it("TC-018: reservation_in_progress returns 409 without calling gateway", async () => {
    const repo = makeCoordinatedRepo({
      reserveOrder: vi.fn(async () => ({
        outcome: "reservation_in_progress" as const,
        order: reservedOrder,
        enrollmentStatus: null,
      })),
    });
    const gateway = makeGateway();

    await expect(
      createCoursePaymentOrder(student, { courseId: COURSE_ID, idempotencyKey: "idem-key-12345678" }, meta, {
        repo,
        gateway,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });

    expect(gateway.createOrder).not.toHaveBeenCalled();
  });
});
