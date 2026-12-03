import { describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import { RazorpayPaymentGateway } from "@/shared/lib/payments/razorpay.adapter";
import {
  createCoursePaymentOrder,
  handleRazorpayWebhook,
} from "@/modules/payments/services/payments.service";
import type { PaymentsRepository } from "@/modules/payments/repositories/payments.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type { PaymentOrderDTO } from "@/modules/payments/types/payments.types";

function makeStudent(id = "student-1"): AuthenticatedContext {
  return {
    userId: id,
    email: "student@nexorium.in",
    profile: {
      id,
      email: "student@nexorium.in",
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

const sampleOrder: PaymentOrderDTO = {
  id: "ord-db-1",
  studentId: "student-1",
  courseId: "course-paid-1",
  amountPaise: 199900,
  currency: "INR",
  idempotencyKey: "idem-key-12345678",
  gatewayOrderId: "order_rzp_123",
  status: "created",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function makeRepo(overrides: Partial<PaymentsRepository> = {}): PaymentsRepository {
  return {
    getCoursePricingInfo: async () => ({
      id: "course-paid-1",
      title: "System Design",
      status: "published",
      pricePaise: 199900,
      requiresVerifiedStudent: true,
    }),
    getStudentVerificationStatus: async () => "verified",
    hasActiveOrCompletedEnrollment: async () => false,
    getOrderByIdempotencyKey: async () => null,
    getOpenOrderForCourse: async () => null,
    getOrderByGatewayOrderId: async () => sampleOrder,
    createOrder: async () => sampleOrder,
    updateOrderStatus: async (_id, status) => ({ ...sampleOrder, status }),
    findTransactionByEventOrPaymentId: async () => null,
    recordTransaction: async (p) => ({
      id: "tx-1",
      orderId: p.orderId,
      gatewayPaymentId: p.gatewayPaymentId,
      webhookEventId: p.webhookEventId,
      amountPaise: p.amountPaise,
      status: p.status,
      signatureVerified: p.signatureVerified,
      createdAt: new Date().toISOString(),
    }),
    activateEnrollmentFromPayment: async () => {},
    listStudentOrders: async () => [sampleOrder],
    ...overrides,
  };
}

describe("payments.service", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };
  const webhookSecret = "whsec_test_secret";
  const gateway = new RazorpayPaymentGateway("rzp_key", "rzp_secret", webhookSecret);

  it("enforces server-side course pricing and idempotent order creation", async () => {
    const gatewayCreateSpy = vi.fn().mockResolvedValue({
      gatewayOrderId: "order_rzp_123",
      amountPaise: 199900,
      currency: "INR",
      keyId: "rzp_key",
    });

    const repo = makeRepo({
      getOrderByIdempotencyKey: async (key) =>
        key === "existing-idem-key-123" ? sampleOrder : null,
    });

    // First call with existing idempotency key returns existing order without calling gateway
    const reused = await createCoursePaymentOrder(
      makeStudent(),
      { courseId: "course-paid-1", idempotencyKey: "existing-idem-key-123" },
      meta,
      {
        repo,
        gateway: {
          ...gateway,
          createOrder: gatewayCreateSpy,
          verifyWebhookSignature: gateway.verifyWebhookSignature.bind(gateway),
          verifyCheckoutSignature: gateway.verifyCheckoutSignature.bind(gateway),
        },
        audit: vi.fn(),
      }
    );

    expect(reused.id).toBe(sampleOrder.id);
    expect(gatewayCreateSpy).not.toHaveBeenCalled();

    // New key uses authoritative server pricePaise (199900)
    await createCoursePaymentOrder(
      makeStudent(),
      { courseId: "course-paid-1", idempotencyKey: "brand-new-idem-key-999" },
      meta,
      {
        repo,
        gateway: {
          ...gateway,
          createOrder: gatewayCreateSpy,
          verifyWebhookSignature: gateway.verifyWebhookSignature.bind(gateway),
          verifyCheckoutSignature: gateway.verifyCheckoutSignature.bind(gateway),
        },
        audit: vi.fn(),
      }
    );

    expect(gatewayCreateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ amountPaise: 199900, currency: "INR" })
    );
  });

  it("rejects webhook with invalid HMAC signature", async () => {
    await expect(
      handleRazorpayWebhook("{}", "bad_sig", meta, {
        repo: makeRepo(),
        gateway,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 401, code: "UNAUTHORIZED" });
  });

  it("settles payment.captured, activates enrollment, and handles webhook replay idempotently", async () => {
    const rawBody = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: "pay_rzp_999",
            order_id: "order_rzp_123",
            amount: 199900,
            method: "upi",
          },
        },
      },
    });
    const sig = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");

    const activateSpy = vi.fn().mockResolvedValue(undefined);
    let txStored = false;

    const repo = makeRepo({
      findTransactionByEventOrPaymentId: async () =>
        txStored
          ? {
              id: "tx-1",
              orderId: sampleOrder.id,
              gatewayPaymentId: "pay_rzp_999",
              webhookEventId: "ev-1",
              amountPaise: 199900,
              status: "captured",
              signatureVerified: true,
              createdAt: new Date().toISOString(),
            }
          : null,
      recordTransaction: async (p) => {
        txStored = true;
        return {
          id: "tx-1",
          orderId: p.orderId,
          gatewayPaymentId: p.gatewayPaymentId,
          webhookEventId: p.webhookEventId,
          amountPaise: p.amountPaise,
          status: p.status,
          signatureVerified: true,
          createdAt: new Date().toISOString(),
        };
      },
      activateEnrollmentFromPayment: activateSpy,
    });

    const first = await handleRazorpayWebhook(rawBody, sig, meta, {
      repo,
      gateway,
      audit: vi.fn(),
    });
    expect(first.processed).toBe(true);
    expect(first.alreadyProcessed).toBe(false);
    expect(activateSpy).toHaveBeenCalledOnce();

    // Replay same webhook
    const replay = await handleRazorpayWebhook(rawBody, sig, meta, {
      repo,
      gateway,
      audit: vi.fn(),
    });
    expect(replay.processed).toBe(true);
    expect(replay.alreadyProcessed).toBe(true);
    expect(activateSpy).toHaveBeenCalledOnce();
  });
});
