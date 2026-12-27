import { describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import { RazorpayPaymentGateway } from "@/shared/lib/payments/razorpay.adapter";
import {
  createCoursePaymentOrder,
  handleRazorpayWebhook,
} from "@/modules/payments/services/payments.service";
import type { PaymentsRepository } from "@/modules/payments/repositories/payments.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type {
  PaymentOrderDTO,
  PaymentWebhookProcessingResult,
  ProcessPaymentWebhookParams,
} from "@/modules/payments/types/payments.types";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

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

function settledResult(
  overrides: Partial<PaymentWebhookProcessingResult> = {}
): PaymentWebhookProcessingResult {
  return {
    outcome: "settled",
    orderId: sampleOrder.id,
    studentId: sampleOrder.studentId,
    courseId: sampleOrder.courseId,
    orderStatus: "paid",
    transactionId: "tx-1",
    existingTransactionId: null,
    reconciliationReason: null,
    enrollmentId: "enr-1",
    enrollmentStatus: "active",
    alreadyProcessed: false,
    ...overrides,
  };
}

function makeRepo(
  overrides: Partial<PaymentsRepository> = {}
): PaymentsRepository {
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
    createOrder: async () => sampleOrder,
    processWebhookEvent: async () => settledResult(),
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

const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };
const webhookSecret = "whsec_test_secret";
const gateway = new RazorpayPaymentGateway("rzp_key", "rzp_secret", webhookSecret);

function signBody(rawBody: string): string {
  return crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex");
}

function buildWebhookBody(options: {
  event?: string;
  paymentId?: string | null;
  orderId?: string | null;
  amount?: number | null;
  currency?: string | null;
  method?: string;
} = {}): string {
  const entity: Record<string, unknown> = {};
  if (options.paymentId !== null) entity.id = options.paymentId ?? "pay_rzp_999";
  if (options.orderId !== null) entity.order_id = options.orderId ?? "order_rzp_123";
  if (options.amount !== null) entity.amount = options.amount ?? 199900;
  if (options.currency !== null) entity.currency = options.currency ?? "INR";
  entity.method = options.method ?? "upi";

  return JSON.stringify({
    event: options.event ?? "payment.captured",
    payload: { payment: { entity } },
  });
}

describe("payments.service", () => {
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

    const reused = await createCoursePaymentOrder(
      makeStudent(),
      { courseId: "course-paid-1", idempotencyKey: "existing-idem-key-123" },
      meta,
      {
        repo,
        gateway: {
          ...gateway,
          createOrder: gatewayCreateSpy,
          getPublicKeyId: () => "rzp_key",
          verifyWebhookSignature: gateway.verifyWebhookSignature.bind(gateway),
          verifyCheckoutSignature: gateway.verifyCheckoutSignature.bind(gateway),
        },
        audit: vi.fn(),
      }
    );

    expect(reused.id).toBe(sampleOrder.id);
    expect(gatewayCreateSpy).not.toHaveBeenCalled();

    await createCoursePaymentOrder(
      makeStudent(),
      { courseId: "course-paid-1", idempotencyKey: "brand-new-idem-key-999" },
      meta,
      {
        repo,
        gateway: {
          ...gateway,
          createOrder: gatewayCreateSpy,
          getPublicKeyId: () => "rzp_key",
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

  it("TC-019: rejects webhook with invalid HMAC signature before any repository call", async () => {
    const processSpy = vi.fn();
    const rawBody = buildWebhookBody();

    await expect(
      handleRazorpayWebhook(rawBody, "bad_sig", meta, {
        repo: makeRepo({ processWebhookEvent: processSpy }),
        gateway,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 401, code: "UNAUTHORIZED" });
    expect(processSpy).not.toHaveBeenCalled();
  });

  it("TC-001/TC-002: invokes a single atomic settlement RPC and audits successful activation", async () => {
    const rawBody = buildWebhookBody();
    const sig = signBody(rawBody);
    const processSpy = vi
      .fn<(params: ProcessPaymentWebhookParams) => Promise<PaymentWebhookProcessingResult>>()
      .mockResolvedValue(settledResult());
    const auditSpy = vi.fn().mockResolvedValue(undefined);

    const result = await handleRazorpayWebhook(rawBody, sig, meta, {
      repo: makeRepo({ processWebhookEvent: processSpy }),
      gateway,
      audit: auditSpy,
      notificationDeps: createNotificationTestDeps().deps,
    });

    expect(result).toEqual({
      processed: true,
      alreadyProcessed: false,
      eventType: "payment.captured",
    });
    expect(processSpy).toHaveBeenCalledTimes(1);

    const params = processSpy.mock.calls[0]?.[0];
    expect(params).toMatchObject({
      eventType: "payment.captured",
      gatewayOrderId: "order_rzp_123",
      gatewayPaymentId: "pay_rzp_999",
      amountPaise: 199900,
      currency: "INR",
      rawEventSummary: {
        eventType: "payment.captured",
        gatewayOrderId: "order_rzp_123",
        gatewayPaymentId: "pay_rzp_999",
        method: "upi",
      },
    });
    expect(params?.webhookEventId).toBe(
      crypto
        .createHash("sha256")
        .update(`payment.captured:pay_rzp_999:${rawBody}`)
        .digest("hex")
    );

    expect(auditSpy).toHaveBeenCalledTimes(1);
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: "student-1",
        actorRole: "system_webhook",
        action: "payment.captured.settled",
        targetType: "payment_order",
        targetId: "ord-db-1",
        metadata: expect.objectContaining({
          courseId: "course-paid-1",
          amountPaise: 199900,
          gatewayPaymentId: "pay_rzp_999",
          enrollmentId: "enr-1",
        }),
      })
    );
  });

  it("TC-003: duplicate webhook delivery is acknowledged idempotently without repeat business effects", async () => {
    const rawBody = buildWebhookBody();
    const sig = signBody(rawBody);
    const seenEvents = new Set<string>();
    const processSpy = vi.fn(async (params: ProcessPaymentWebhookParams) => {
      if (seenEvents.has(params.webhookEventId)) {
        return settledResult({ outcome: "already_processed", alreadyProcessed: true });
      }
      seenEvents.add(params.webhookEventId);
      return settledResult();
    });
    const auditSpy = vi.fn().mockResolvedValue(undefined);

    const deps = {
      repo: makeRepo({ processWebhookEvent: processSpy }),
      gateway,
      audit: auditSpy,
      notificationDeps: createNotificationTestDeps().deps,
    };

    const first = await handleRazorpayWebhook(rawBody, sig, meta, deps);
    const replay = await handleRazorpayWebhook(rawBody, sig, meta, deps);

    expect(first).toEqual({
      processed: true,
      alreadyProcessed: false,
      eventType: "payment.captured",
    });
    expect(replay).toEqual({
      processed: true,
      alreadyProcessed: true,
      eventType: "payment.captured",
    });
    expect(processSpy).toHaveBeenCalledTimes(2);
    expect(auditSpy).toHaveBeenCalledTimes(1);
  });

  it("TC-004/TC-014: duplicate payment or replay after payment returns predictable idempotent result", async () => {
    const rawBody = buildWebhookBody({ paymentId: "pay_duplicate_1" });
    const sig = signBody(rawBody);
    const processSpy = vi.fn().mockResolvedValue(
      settledResult({
        outcome: "already_processed",
        alreadyProcessed: true,
        transactionId: "tx-existing",
      })
    );
    const auditSpy = vi.fn();

    const result = await handleRazorpayWebhook(rawBody, sig, meta, {
      repo: makeRepo({ processWebhookEvent: processSpy }),
      gateway,
      audit: auditSpy,
      notificationDeps: createNotificationTestDeps().deps,
    });

    expect(result).toEqual({
      processed: true,
      alreadyProcessed: true,
      eventType: "payment.captured",
    });
    expect(auditSpy).not.toHaveBeenCalled();
  });

  it("TC-028/TC-029: distinct second capture is acknowledged, audited once, and surfaced operationally without touching settlement", async () => {
    const rawBody = buildWebhookBody({ paymentId: "pay_second_capture_1" });
    const sig = signBody(rawBody);
    let reconciled = false;
    const processSpy = vi.fn(async () => {
      if (reconciled) {
        return settledResult({
          outcome: "already_processed",
          alreadyProcessed: true,
          transactionId: "tx-second-1",
          existingTransactionId: "tx-first-1",
        });
      }
      reconciled = true;
      return settledResult({
        outcome: "reconciliation_required",
        orderStatus: "paid",
        transactionId: "tx-second-1",
        existingTransactionId: "tx-first-1",
        reconciliationReason: "distinct_capture_on_paid_order",
      });
    });
    const auditSpy = vi.fn().mockResolvedValue(undefined);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const deps = {
      repo: makeRepo({ processWebhookEvent: processSpy }),
      gateway,
      audit: auditSpy,
      notificationDeps: createNotificationTestDeps().deps,
    };

    try {
      const first = await handleRazorpayWebhook(rawBody, sig, meta, deps);
      const replay = await handleRazorpayWebhook(rawBody, sig, meta, deps);

      expect(first).toEqual({
        processed: true,
        alreadyProcessed: false,
        eventType: "payment.captured",
      });
      expect(replay).toEqual({
        processed: true,
        alreadyProcessed: true,
        eventType: "payment.captured",
      });

      expect(auditSpy).toHaveBeenCalledTimes(1);
      expect(auditSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          actorId: "student-1",
          actorRole: "system_webhook",
          action: "payment.captured.reconciliation_required",
          targetType: "payment_order",
          targetId: "ord-db-1",
          metadata: expect.objectContaining({
            courseId: "course-paid-1",
            amountPaise: 199900,
            currency: "INR",
            gatewayPaymentId: "pay_second_capture_1",
            transactionId: "tx-second-1",
            existingTransactionId: "tx-first-1",
            reason: "distinct_capture_on_paid_order",
          }),
        })
      );
      expect(auditSpy).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: "payment.captured.settled" })
      );
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        "[PAYMENT_RECONCILIATION_REQUIRED]",
        expect.objectContaining({
          orderId: "ord-db-1",
          gatewayPaymentId: "pay_second_capture_1",
          transactionId: "tx-second-1",
          existingTransactionId: "tx-first-1",
          reason: "distinct_capture_on_paid_order",
        })
      );
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("TC-006: unknown payment order surfaces 404 and does not audit", async () => {
    const rawBody = buildWebhookBody();
    const sig = signBody(rawBody);
    const auditSpy = vi.fn();

    await expect(
      handleRazorpayWebhook(rawBody, sig, meta, {
        repo: makeRepo({
          processWebhookEvent: async () =>
            settledResult({
              outcome: "order_not_found",
              orderId: null,
              studentId: null,
              courseId: null,
              orderStatus: null,
              transactionId: null,
              enrollmentId: null,
              enrollmentStatus: null,
            }),
        }),
        gateway,
        audit: auditSpy,
      })
    ).rejects.toMatchObject({ statusCode: 404, code: "NOT_FOUND" });
    expect(auditSpy).not.toHaveBeenCalled();
  });

  it("TC-007: amount mismatch is rejected with 422 and does not audit", async () => {
    const rawBody = buildWebhookBody({ amount: 100 });
    const sig = signBody(rawBody);
    const auditSpy = vi.fn();

    await expect(
      handleRazorpayWebhook(rawBody, sig, meta, {
        repo: makeRepo({
          processWebhookEvent: async () =>
            settledResult({
              outcome: "amount_mismatch",
              orderStatus: "created",
              transactionId: null,
              enrollmentId: null,
              enrollmentStatus: null,
            }),
        }),
        gateway,
        audit: auditSpy,
      })
    ).rejects.toMatchObject({ statusCode: 422, code: "UNPROCESSABLE_ENTITY" });
    expect(auditSpy).not.toHaveBeenCalled();
  });

  it("TC-008: currency mismatch is rejected with 422 and does not audit", async () => {
    const rawBody = buildWebhookBody({ currency: "USD" });
    const sig = signBody(rawBody);
    const auditSpy = vi.fn();

    await expect(
      handleRazorpayWebhook(rawBody, sig, meta, {
        repo: makeRepo({
          processWebhookEvent: async () =>
            settledResult({
              outcome: "currency_mismatch",
              orderStatus: "created",
              transactionId: null,
              enrollmentId: null,
              enrollmentStatus: null,
            }),
        }),
        gateway,
        audit: auditSpy,
      })
    ).rejects.toMatchObject({ statusCode: 422, code: "UNPROCESSABLE_ENTITY" });
    expect(auditSpy).not.toHaveBeenCalled();
  });

  it.each([
    ["transaction insertion failure", "transaction insert failed"],
    ["order status update failure", "order update failed"],
    ["enrollment activation failure", "enrollment insert failed"],
  ])(
    "TC-009/TC-010/TC-011/TC-012: %s propagates as retryable failure and never returns success",
    async (_label, message) => {
      const rawBody = buildWebhookBody();
      const sig = signBody(rawBody);
      const auditSpy = vi.fn();

      await expect(
        handleRazorpayWebhook(rawBody, sig, meta, {
          repo: makeRepo({
            processWebhookEvent: async () => {
              throw new Error(message);
            },
          }),
          gateway,
          audit: auditSpy,
        })
      ).rejects.toThrow(message);
      expect(auditSpy).not.toHaveBeenCalled();
    }
  );

  it("TC-013: retry after a failed settlement is processable with the same deterministic event id", async () => {
    const rawBody = buildWebhookBody({ paymentId: "pay_retry_1" });
    const sig = signBody(rawBody);
    const receivedEventIds: string[] = [];
    let attempt = 0;
    const processSpy = vi.fn(async (params: ProcessPaymentWebhookParams) => {
      receivedEventIds.push(params.webhookEventId);
      attempt += 1;
      if (attempt === 1) throw new Error("transient db failure");
      return settledResult();
    });
    const auditSpy = vi.fn().mockResolvedValue(undefined);
    const deps = {
      repo: makeRepo({ processWebhookEvent: processSpy }),
      gateway,
      audit: auditSpy,
      notificationDeps: createNotificationTestDeps().deps,
    };

    await expect(handleRazorpayWebhook(rawBody, sig, meta, deps)).rejects.toThrow(
      "transient db failure"
    );
    const retry = await handleRazorpayWebhook(rawBody, sig, meta, deps);

    expect(retry).toEqual({
      processed: true,
      alreadyProcessed: false,
      eventType: "payment.captured",
    });
    expect(receivedEventIds).toHaveLength(2);
    expect(receivedEventIds[0]).toBe(receivedEventIds[1]);
    expect(auditSpy).toHaveBeenCalledTimes(1);
  });

  it("TC-015: late payment.failed event after successful payment is acknowledged without order downgrade audit", async () => {
    const rawBody = buildWebhookBody({
      event: "payment.failed",
      paymentId: "pay_failed_late",
    });
    const sig = signBody(rawBody);
    const processSpy = vi.fn().mockResolvedValue(
      settledResult({
        outcome: "failed_recorded",
        orderStatus: "paid",
        enrollmentId: null,
        enrollmentStatus: null,
        transactionId: "tx-failed-1",
      })
    );
    const auditSpy = vi.fn();

    const result = await handleRazorpayWebhook(rawBody, sig, meta, {
      repo: makeRepo({ processWebhookEvent: processSpy }),
      gateway,
      audit: auditSpy,
      notificationDeps: createNotificationTestDeps().deps,
    });

    expect(result).toEqual({
      processed: true,
      alreadyProcessed: false,
      eventType: "payment.failed",
    });
    expect(processSpy).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "payment.failed" })
    );
    expect(auditSpy).not.toHaveBeenCalled();
  });

  it("TC-016: failed attempt followed by valid captured payment succeeds", async () => {
    const seenFailed = new Set<string>();
    const processSpy = vi.fn(async (params: ProcessPaymentWebhookParams) => {
      if (params.eventType === "payment.failed") {
        seenFailed.add(params.gatewayPaymentId ?? "");
        return settledResult({
          outcome: "failed_recorded",
          orderStatus: "failed",
          transactionId: "tx-failed-1",
          enrollmentId: null,
          enrollmentStatus: null,
        });
      }
      return settledResult({ outcome: "settled", orderStatus: "paid" });
    });
    const auditSpy = vi.fn().mockResolvedValue(undefined);
    const deps = {
      repo: makeRepo({ processWebhookEvent: processSpy }),
      gateway,
      audit: auditSpy,
      notificationDeps: createNotificationTestDeps().deps,
    };

    const failedBody = buildWebhookBody({
      event: "payment.failed",
      paymentId: "pay_attempt_failed",
      method: "card",
    });
    const failedResult = await handleRazorpayWebhook(
      failedBody,
      signBody(failedBody),
      meta,
      deps
    );

    const successBody = buildWebhookBody({
      event: "payment.captured",
      paymentId: "pay_attempt_success",
    });
    const successResult = await handleRazorpayWebhook(
      successBody,
      signBody(successBody),
      meta,
      deps
    );

    expect(failedResult).toEqual({
      processed: true,
      alreadyProcessed: false,
      eventType: "payment.failed",
    });
    expect(successResult).toEqual({
      processed: true,
      alreadyProcessed: false,
      eventType: "payment.captured",
    });
    expect(seenFailed.size).toBe(1);
    expect(auditSpy).toHaveBeenCalledTimes(1);
  });

  it("TC-022: conflicting duplicate payment data is rejected with 409 and no audit", async () => {
    const rawBody = buildWebhookBody({ paymentId: "pay_conflict_1" });
    const sig = signBody(rawBody);
    const auditSpy = vi.fn();

    await expect(
      handleRazorpayWebhook(rawBody, sig, meta, {
        repo: makeRepo({
          processWebhookEvent: async () =>
            settledResult({
              outcome: "conflict",
              transactionId: null,
              enrollmentId: null,
              enrollmentStatus: null,
            }),
        }),
        gateway,
        audit: auditSpy,
      })
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });
    expect(auditSpy).not.toHaveBeenCalled();
  });

  it("TC-025: webhook responses are consistent for ignored, malformed, and invalid payloads", async () => {
    const processSpy = vi.fn();
    const deps = {
      repo: makeRepo({ processWebhookEvent: processSpy }),
      gateway,
      audit: vi.fn(),
    };

    // Unsupported event is ignored without touching the database.
    const ignoredBody = buildWebhookBody({ event: "order.paid" });
    const ignored = await handleRazorpayWebhook(
      ignoredBody,
      signBody(ignoredBody),
      meta,
      deps
    );
    expect(ignored).toEqual({
      processed: false,
      alreadyProcessed: false,
      eventType: "order.paid",
    });

    // Supported event without order reference is ignored consistently.
    const noOrderBody = buildWebhookBody({ orderId: null });
    const noOrder = await handleRazorpayWebhook(
      noOrderBody,
      signBody(noOrderBody),
      meta,
      deps
    );
    expect(noOrder).toEqual({
      processed: false,
      alreadyProcessed: false,
      eventType: "payment.captured",
    });

    expect(processSpy).not.toHaveBeenCalled();

    // Malformed JSON.
    const malformed = "{bad-json";
    await expect(
      handleRazorpayWebhook(malformed, signBody(malformed), meta, deps)
    ).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });

    // Missing payment reference, amount, or currency.
    for (const body of [
      buildWebhookBody({ paymentId: null }),
      buildWebhookBody({ amount: null }),
      buildWebhookBody({ amount: 0 }),
      buildWebhookBody({ currency: null }),
      buildWebhookBody({ currency: "   " }),
    ]) {
      await expect(
        handleRazorpayWebhook(body, signBody(body), meta, deps)
      ).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });
    }

    // Structured outcomes map consistently to safe API errors.
    for (const [outcome, statusCode, code] of [
      ["invalid_payload", 400, "VALIDATION_ERROR"],
      ["invalid_state", 409, "CONFLICT"],
      ["conflict", 409, "CONFLICT"],
      ["amount_mismatch", 422, "UNPROCESSABLE_ENTITY"],
      ["currency_mismatch", 422, "UNPROCESSABLE_ENTITY"],
    ] as const) {
      const body = buildWebhookBody();
      await expect(
        handleRazorpayWebhook(body, signBody(body), meta, {
          repo: makeRepo({
            processWebhookEvent: async () =>
              settledResult({
                outcome,
                transactionId: null,
                enrollmentId: null,
                enrollmentStatus: null,
              }),
          }),
          gateway,
          audit: vi.fn(),
        })
      ).rejects.toMatchObject({ statusCode, code });
    }
  });
});
