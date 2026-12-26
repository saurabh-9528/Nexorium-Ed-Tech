import { describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import { RazorpayPaymentGateway } from "@/shared/lib/payments/razorpay.adapter";
import { ApiError } from "@/shared/lib/api-response";
import {
  createCoursePaymentOrder,
  derivePaymentDisplayStatus,
  getPaymentStatus,
  verifyCheckoutPayment,
} from "@/modules/payments/services/payments.service";
import type { PaymentsRepository } from "@/modules/payments/repositories/payments.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type {
  PaymentOrderDTO,
  PaymentTransactionSummary,
} from "@/modules/payments/types/payments.types";

const COURSE_ID = "11111111-1111-4111-8111-111111111111";
const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };
const webhookSecret = "whsec_test_secret";
const keySecret = "rzp_secret_test";
const gateway = new RazorpayPaymentGateway("rzp_test_key123", keySecret, webhookSecret);

function makeStudent(id = "student-1"): AuthenticatedContext {
  return {
    userId: id,
    email: "student@nexorium.in",
    profile: {
      id,
      email: "student@nexorium.in",
      fullName: "Aarav Sharma",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: id, role: "student", collegeId: null }],
    activeRoles: ["student"],
    partnerCollegeId: null,
  };
}

const sampleOrder: PaymentOrderDTO = {
  id: "ord-db-1",
  studentId: "student-1",
  courseId: COURSE_ID,
  amountPaise: 199900,
  currency: "INR",
  idempotencyKey: "idem-key-12345678",
  gatewayOrderId: "order_rzp_123",
  status: "created",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function capturedTx(overrides: Partial<PaymentTransactionSummary> = {}): PaymentTransactionSummary {
  return {
    id: "tx-1",
    gatewayPaymentId: "pay_123",
    amountPaise: 199900,
    status: "captured",
    rawEventSummary: { currency: "INR", amountPaise: 199900 },
    ...overrides,
  };
}

function makeRepo(overrides: Partial<PaymentsRepository> = {}): PaymentsRepository {
  return {
    getCoursePricingInfo: async () => ({
      id: COURSE_ID,
      title: "System Design Basics",
      status: "published",
      pricePaise: 199900,
      requiresVerifiedStudent: true,
    }),
    getStudentVerificationStatus: async () => "verified",
    hasActiveOrCompletedEnrollment: async () => false,
    getOrderByIdempotencyKey: async () => null,
    getOpenOrderForCourse: async () => null,
    createOrder: async () => sampleOrder,
    processWebhookEvent: vi.fn(async () => {
      throw new Error("webhook RPC must not be called by checkout verification");
    }),
    listStudentOrders: async () => [sampleOrder],
    getStudentContactInfo: async () => ({
      fullName: "Aarav Sharma",
      email: "student@nexorium.in",
      mobile: "+919876543210",
    }),
    getOrderByGatewayOrderId: async () => sampleOrder,
    getEnrollmentStatus: async () => null,
    listOrderTransactions: async () => [],
    ...overrides,
  };
}

function signCheckout(gatewayOrderId: string, gatewayPaymentId: string): string {
  return crypto
    .createHmac("sha256", keySecret)
    .update(`${gatewayOrderId}|${gatewayPaymentId}`)
    .digest("hex");
}

const validVerifyInput = {
  gatewayOrderId: "order_rzp_123",
  gatewayPaymentId: "pay_123",
  razorpaySignature: signCheckout("order_rzp_123", "pay_123"),
};

// ---------------------------------------------------------------------------
// Order creation session (TC-006, TC-007 + eligibility TC-003/TC-004)
// ---------------------------------------------------------------------------

describe("createCoursePaymentOrder checkout session", () => {
  it("TC-006: creates a server-priced order and returns public checkout inputs only", async () => {
    const gatewayCreateSpy = vi.fn().mockResolvedValue({
      gatewayOrderId: "order_rzp_123",
      amountPaise: 199900,
      currency: "INR",
      keyId: "rzp_test_key123",
    });
    const auditSpy = vi.fn().mockResolvedValue(undefined);

    const session = await createCoursePaymentOrder(
      makeStudent(),
      { courseId: COURSE_ID, idempotencyKey: "brand-new-idem-key-999" },
      meta,
      {
        repo: makeRepo(),
        gateway: {
          providerName: "razorpay",
          getPublicKeyId: () => "rzp_test_key123",
          verifyWebhookSignature: gateway.verifyWebhookSignature.bind(gateway),
          verifyCheckoutSignature: gateway.verifyCheckoutSignature.bind(gateway),
          createOrder: gatewayCreateSpy,
        },
        audit: auditSpy,
      }
    );

    expect(gatewayCreateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ amountPaise: 199900, currency: "INR" })
    );
    expect(session).toMatchObject({
      gatewayOrderId: "order_rzp_123",
      amountPaise: 199900,
      currency: "INR",
      keyId: "rzp_test_key123",
      courseTitle: "System Design Basics",
      prefill: {
        name: "Aarav Sharma",
        email: "student@nexorium.in",
        contact: "+919876543210",
      },
    });
    expect(JSON.stringify(session)).not.toContain(keySecret);
    expect(JSON.stringify(session)).not.toContain(webhookSecret);
  });

  it("reuses an open created order without calling the gateway again", async () => {
    const gatewayCreateSpy = vi.fn();
    const session = await createCoursePaymentOrder(
      makeStudent(),
      { courseId: COURSE_ID, idempotencyKey: "another-idem-key-777" },
      meta,
      {
        repo: makeRepo({ getOpenOrderForCourse: async () => sampleOrder }),
        gateway: {
          providerName: "razorpay",
          getPublicKeyId: () => "rzp_test_key123",
          verifyWebhookSignature: gateway.verifyWebhookSignature.bind(gateway),
          verifyCheckoutSignature: gateway.verifyCheckoutSignature.bind(gateway),
          createOrder: gatewayCreateSpy,
        },
        audit: vi.fn(),
      }
    );

    expect(gatewayCreateSpy).not.toHaveBeenCalled();
    expect(session.gatewayOrderId).toBe("order_rzp_123");
    expect(session.keyId).toBe("rzp_test_key123");
  });

  it("TC-007: gateway order creation failure propagates and nothing is persisted", async () => {
    const repoCreateSpy = vi.fn();
    await expect(
      createCoursePaymentOrder(
        makeStudent(),
        { courseId: COURSE_ID, idempotencyKey: "fail-idem-key-12345" },
        meta,
        {
          repo: makeRepo({ createOrder: repoCreateSpy }),
          gateway: {
            providerName: "razorpay",
            getPublicKeyId: () => "rzp_test_key123",
            verifyWebhookSignature: gateway.verifyWebhookSignature.bind(gateway),
            verifyCheckoutSignature: gateway.verifyCheckoutSignature.bind(gateway),
            createOrder: async () => {
              throw new ApiError(502, "INTERNAL_ERROR", "Unable to initialize payment order with gateway.");
            },
          },
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 502 });
    expect(repoCreateSpy).not.toHaveBeenCalled();
  });

  it("TC-003: unverified student cannot create a payment order for a gated course", async () => {
    await expect(
      createCoursePaymentOrder(
        makeStudent(),
        { courseId: COURSE_ID, idempotencyKey: "unverified-idem-123" },
        meta,
        {
          repo: makeRepo({ getStudentVerificationStatus: async () => "pending" }),
          gateway,
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("TC-004: already-enrolled student is blocked from a new payment order", async () => {
    await expect(
      createCoursePaymentOrder(
        makeStudent(),
        { courseId: COURSE_ID, idempotencyKey: "enrolled-idem-12345" },
        meta,
        {
          repo: makeRepo({ hasActiveOrCompletedEnrollment: async () => true }),
          gateway,
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });
  });
});

// ---------------------------------------------------------------------------
// Server-side verification (TC-016..TC-018, TC-027, TC-033)
// ---------------------------------------------------------------------------

describe("verifyCheckoutPayment", () => {
  it("TC-016: valid signature verifies against the server-stored order without enrolling", async () => {
    const auditSpy = vi.fn().mockResolvedValue(undefined);
    const repo = makeRepo({ listOrderTransactions: async () => [] });

    const result = await verifyCheckoutPayment(makeStudent(), validVerifyInput, meta, {
      repo,
      gateway,
      audit: auditSpy,
    });

    expect(result).toMatchObject({
      verified: true,
      gatewayOrderId: "order_rzp_123",
      gatewayPaymentId: "pay_123",
      courseId: COURSE_ID,
      orderStatus: "created",
      displayStatus: "order_created",
      enrolled: false,
    });
    expect(repo.processWebhookEvent).not.toHaveBeenCalled();
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({ action: "payment.checkout.verified" })
    );
  });

  it("TC-017: invalid checkout signature is rejected with 401 and no audit", async () => {
    const auditSpy = vi.fn();
    await expect(
      verifyCheckoutPayment(
        makeStudent(),
        { ...validVerifyInput, razorpaySignature: "b".repeat(64) },
        meta,
        { repo: makeRepo(), gateway, audit: auditSpy }
      )
    ).rejects.toMatchObject({ statusCode: 401, code: "UNAUTHORIZED" });
    expect(auditSpy).not.toHaveBeenCalled();
  });

  it("TC-018: order owned by another student is rejected", async () => {
    const foreignOrder = { ...sampleOrder, studentId: "someone-else" };
    await expect(
      verifyCheckoutPayment(makeStudent(), validVerifyInput, meta, {
        repo: makeRepo({ getOrderByGatewayOrderId: async () => foreignOrder }),
        gateway,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("unknown gateway order is rejected with 404", async () => {
    await expect(
      verifyCheckoutPayment(makeStudent(), validVerifyInput, meta, {
        repo: makeRepo({ getOrderByGatewayOrderId: async () => null }),
        gateway,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 404, code: "NOT_FOUND" });
  });

  it("TC-027: duplicate verification callbacks are idempotent once settled", async () => {
    const repo = makeRepo({
      getOrderByGatewayOrderId: async () => ({ ...sampleOrder, status: "paid" as const }),
      getEnrollmentStatus: async () => ({ id: "enr-1", status: "active" }),
      listOrderTransactions: async () => [capturedTx()],
    });
    const deps = { repo, gateway, audit: vi.fn().mockResolvedValue(undefined) };

    const first = await verifyCheckoutPayment(makeStudent(), validVerifyInput, meta, deps);
    const second = await verifyCheckoutPayment(makeStudent(), validVerifyInput, meta, deps);

    expect(first).toMatchObject({ verified: true, enrolled: true, displayStatus: "enrolled" });
    expect(second).toEqual(first);
    expect(repo.processWebhookEvent).not.toHaveBeenCalled();
  });

  it("TC-033: a verified callback alone never activates enrollment", async () => {
    const repo = makeRepo({
      getOrderByGatewayOrderId: async () => sampleOrder, // still created
      getEnrollmentStatus: async () => null,
      listOrderTransactions: async () => [],
    });

    const result = await verifyCheckoutPayment(makeStudent(), validVerifyInput, meta, {
      repo,
      gateway,
      audit: vi.fn().mockResolvedValue(undefined),
    });

    expect(result.enrolled).toBe(false);
    expect(result.displayStatus).toBe("order_created");
    expect(repo.processWebhookEvent).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Payment status derivation + endpoint service (TC-022, TC-031, TC-032, TC-034)
// ---------------------------------------------------------------------------

describe("payment status", () => {
  it("TC-032: completed enrollment remains enrolled and preserved in status", async () => {
    const result = await getPaymentStatus(makeStudent(), "order_rzp_123", {
      repo: makeRepo({
        getOrderByGatewayOrderId: async () => ({ ...sampleOrder, status: "paid" as const }),
        getEnrollmentStatus: async () => ({ id: "enr-9", status: "completed" }),
        listOrderTransactions: async () => [capturedTx()],
      }),
      gateway,
      audit: vi.fn(),
    });

    expect(result).toMatchObject({
      displayStatus: "enrolled",
      enrolled: true,
      enrollmentStatus: "completed",
      canRetry: false,
    });
  });

  it("TC-031: expired order reports order_expired and allows a fresh retry", async () => {
    const result = await getPaymentStatus(makeStudent(), "order_rzp_123", {
      repo: makeRepo({
        getOrderByGatewayOrderId: async () => ({ ...sampleOrder, status: "expired" as const }),
      }),
      gateway,
      audit: vi.fn(),
    });
    expect(result).toMatchObject({ displayStatus: "order_expired", canRetry: true, enrolled: false });
  });

  it("TC-034: paid order without enrollment but flagged reconciliation capture requires review", async () => {
    const result = await getPaymentStatus(makeStudent(), "order_rzp_123", {
      repo: makeRepo({
        getOrderByGatewayOrderId: async () => ({ ...sampleOrder, status: "paid" as const }),
        getEnrollmentStatus: async () => null,
        listOrderTransactions: async () => [
          capturedTx(),
          capturedTx({
            id: "tx-2",
            gatewayPaymentId: "pay_second",
            rawEventSummary: { reconciliationRequired: true },
          }),
        ],
      }),
      gateway,
      audit: vi.fn(),
    });
    expect(result).toMatchObject({
      displayStatus: "reconciliation_required",
      enrolled: false,
      canRetry: false,
    });
  });

  it("status for another student's order is hidden as 404", async () => {
    await expect(
      getPaymentStatus(makeStudent(), "order_rzp_123", {
        repo: makeRepo({
          getOrderByGatewayOrderId: async () => ({ ...sampleOrder, studentId: "someone-else" }),
        }),
        gateway,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 404, code: "NOT_FOUND" });
  });

  it("derivePaymentDisplayStatus covers created/failed/refunded mappings", () => {
    expect(
      derivePaymentDisplayStatus({ orderStatus: "created", enrollmentStatus: null, transactions: [] })
    ).toBe("order_created");
    expect(
      derivePaymentDisplayStatus({
        orderStatus: "created",
        enrollmentStatus: null,
        transactions: [capturedTx({ status: "failed" })],
      })
    ).toBe("payment_failed");
    expect(
      derivePaymentDisplayStatus({ orderStatus: "refunded", enrollmentStatus: "revoked", transactions: [capturedTx()] })
    ).toBe("order_refunded");
    expect(
      derivePaymentDisplayStatus({ orderStatus: "failed", enrollmentStatus: null, transactions: [] })
    ).toBe("payment_failed");
  });
});

describe("order reuse safeguards", () => {
  it.each([{ courseId: "other" }, { amountPaise: 1 }, { status: "expired" as const },
    { currency: "USD" }, { gatewayOrderId: null }])("blocks incompatible order %o", async override => {
    await expect(createCoursePaymentOrder(makeStudent(),
      { courseId: COURSE_ID, idempotencyKey: sampleOrder.idempotencyKey }, meta,
      { gateway, repo: makeRepo({ getOrderByIdempotencyKey: async () => ({ ...sampleOrder, ...override }) }), audit: vi.fn() }
    )).rejects.toMatchObject({ statusCode: 409 });
  });
});
