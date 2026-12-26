import "server-only";
import crypto from "node:crypto";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import { getPaymentGatewayProvider } from "@/shared/lib/payments/razorpay.adapter";
import {
  GatewayOrderError,
  type PaymentGatewayProvider,
} from "@/shared/lib/payments/types";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultPaymentsRepository,
  type PaymentsRepository,
} from "@/modules/payments/repositories/payments.repository";
import type { CreatePaymentOrderInput } from "@/modules/payments/schemas/payments.schema";
import type {
  CreatePaymentOrderSession,
  PaymentDisplayStatus,
  PaymentOrderDTO,
  PaymentStatusSnapshot,
  PaymentTransactionSummary,
  PaymentWebhookResult,
  VerifyCheckoutPaymentInput,
  VerifyCheckoutPaymentResult,
} from "@/modules/payments/types/payments.types";
import {
  emitEnrollmentActivatedEvent,
  emitPaymentFailedEvent,
  emitPaymentReconciliationRequiredEvent,
  emitPaymentSettledEvent,
  type BusinessEventProducerDeps,
} from "@/modules/notifications/events";

export interface PaymentsServiceDeps {
  repo: PaymentsRepository;
  gateway: PaymentGatewayProvider;
  audit: typeof writeAuditLog;
  notificationDeps?: BusinessEventProducerDeps;
}

const defaultDeps: PaymentsServiceDeps = {
  repo: defaultPaymentsRepository,
  gateway: getPaymentGatewayProvider(),
  audit: writeAuditLog,
};

export async function createCoursePaymentOrder(
  actor: AuthenticatedContext,
  input: CreatePaymentOrderInput,
  meta: RequestMeta,
  deps: PaymentsServiceDeps = defaultDeps
) {
  if (!actor.activeRoles.includes("student")) {
    throw new ApiError(403, "FORBIDDEN", "Student role is required to purchase courses.");
  }

  const course = await deps.repo.getCoursePricingInfo(input.courseId);
  if (!course || course.status !== "published") {
    throw new ApiError(404, "NOT_FOUND", "Published course not found.");
  }

  if (course.pricePaise <= 0) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Free courses do not require payment orders."
    );
  }

  if (course.requiresVerifiedStudent) {
    const verificationStatus = await deps.repo.getStudentVerificationStatus(
      actor.userId
    );
    if (verificationStatus !== "verified") {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Student college verification is required before purchasing this course."
      );
    }
  }

  const alreadyEnrolled = await deps.repo.hasActiveOrCompletedEnrollment(
    actor.userId,
    input.courseId
  );
  if (alreadyEnrolled) {
    throw new ApiError(409, "CONFLICT", "You are already enrolled in this course.");
  }

  const keyId = deps.gateway.getPublicKeyId();
  if (!keyId) throw new ApiError(503, "INTERNAL_ERROR", "Payments unavailable.");

  let order: PaymentOrderDTO;

  if (
    deps.repo.reserveOrder &&
    deps.repo.finalizeOrderReservation &&
    deps.repo.failOrderReservation &&
    deps.repo.claimOrderRecovery
  ) {
    const reservation = await deps.repo.reserveOrder({
      studentId: actor.userId,
      courseId: course.id,
      amountPaise: course.pricePaise,
      currency: "INR",
      idempotencyKey: input.idempotencyKey,
    });

    switch (reservation.outcome) {
      case "already_enrolled":
        throw new ApiError(409, "CONFLICT", "You are already enrolled in this course.");
      case "already_paid":
        throw new ApiError(409, "CONFLICT", "This payment order has already been paid.");
      case "idempotency_conflict":
        throw new ApiError(409, "CONFLICT", "Idempotency key conflict.");
      case "idempotency_key_exhausted":
        throw new ApiError(
          409,
          "CONFLICT",
          "This payment attempt has already closed. Please start a new payment."
        );
      case "invalid_state":
        throw new ApiError(409, "CONFLICT", "Payment order is not in a payable state.");
      case "invalid_payload":
        throw new ApiError(400, "VALIDATION_ERROR", "Invalid payment order request.");
      case "reservation_in_progress":
        throw new ApiError(
          409,
          "CONFLICT",
          "A payment order is already being initialized for this course. Please wait a moment and try again."
        );
      case "reuse_existing": {
        if (!reservation.order) {
          throw new ApiError(500, "INTERNAL_ERROR", "Existing payment order could not be loaded.");
        }
        order = reservation.order;
        break;
      }
      case "recovery_required": {
        const pending = reservation.order;
        if (!pending) {
          throw new ApiError(
            503,
            "INTERNAL_ERROR",
            "Payment order recovery is pending. Please try again shortly."
          );
        }
        if (pending.gatewayOrderId) {
          throw new ApiError(
            409,
            "CONFLICT",
            "A previous payment for this course is awaiting confirmation. Please check your payment status before paying again."
          );
        }
        const claimed = await deps.repo.claimOrderRecovery({ orderId: pending.id });
        if (!claimed.claimed || !claimed.order) {
          throw new ApiError(
            409,
            "CONFLICT",
            "A previous payment order is being recovered. Please wait a moment and check your status."
          );
        }
        const receipt = claimed.order.receipt;
        if (!receipt || !deps.gateway.findOrderByReceipt) {
          await deps.repo.failOrderReservation({
            orderId: pending.id,
            outcome: "unknown",
            errorCode: "recovery_unavailable",
          });
          throw new ApiError(
            503,
            "INTERNAL_ERROR",
            "A previous payment order requires reconciliation. Please wait or contact support."
          );
        }

        let existingGatewayOrder;
        try {
          existingGatewayOrder = await deps.gateway.findOrderByReceipt(receipt);
        } catch (err) {
          await deps.repo.failOrderReservation({
            orderId: pending.id,
            outcome: "unknown",
            errorCode: err instanceof GatewayOrderError ? err.errorCode : "recovery_lookup_failed",
          });
          throw new ApiError(
            503,
            "INTERNAL_ERROR",
            "Payment order status is being confirmed. Please try again shortly."
          );
        }

        if (existingGatewayOrder) {
          if (
            !/^order_[A-Za-z0-9_]+$/.test(existingGatewayOrder.gatewayOrderId) ||
            existingGatewayOrder.amountPaise !== pending.amountPaise ||
            existingGatewayOrder.currency !== pending.currency
          ) {
            await deps.repo.failOrderReservation({
              orderId: pending.id,
              outcome: "unknown",
              errorCode: "recovery_mismatch",
            });
            throw new ApiError(
              409,
              "CONFLICT",
              "Recovered payment order requires manual review. Please contact support."
            );
          }

          const finalized = await deps.repo.finalizeOrderReservation({
            orderId: pending.id,
            gatewayOrderId: existingGatewayOrder.gatewayOrderId,
            amountPaise: existingGatewayOrder.amountPaise,
            currency: existingGatewayOrder.currency,
          });
          if (finalized.outcome !== "finalized" || !finalized.order) {
            throw new ApiError(
              409,
              "CONFLICT",
              "Recovered payment order requires manual review. Please contact support."
            );
          }
          order = finalized.order;
          break;
        }

        // Confirmed absent on provider: mark failed_definite so next retry reserves cleanly.
        await deps.repo.failOrderReservation({
          orderId: pending.id,
          outcome: "failed_definite",
          errorCode: "not_found_on_provider",
        });
        throw new ApiError(
          409,
          "CONFLICT",
          "The previous payment initialization did not complete. Please retry payment."
        );
      }
      case "reserved": {
        const reserved = reservation.order;
        if (!reserved) {
          throw new ApiError(500, "INTERNAL_ERROR", "Payment order reservation returned no order.");
        }
        const receipt = reserved.receipt ?? `nx_${reserved.id.replace(/-/g, "")}`;

        let gatewayOrder;
        try {
          // Authoritative server-side amount (never from client).
          // No DB transaction is held open during this external HTTP call.
          gatewayOrder = await deps.gateway.createOrder({
            amountPaise: reserved.amountPaise,
            currency: reserved.currency,
            receipt,
            notes: {
              courseId: course.id,
              studentId: actor.userId,
              orderId: reserved.id,
            },
          });
        } catch (err) {
          const definite = err instanceof GatewayOrderError ? err.definite : false;
          const errorCode =
            err instanceof GatewayOrderError
              ? err.errorCode
              : err instanceof ApiError
                ? err.code.toLowerCase()
                : "gateway_unknown_error";
          try {
            await deps.repo.failOrderReservation({
              orderId: reserved.id,
              outcome: definite ? "failed_definite" : "unknown",
              errorCode,
            });
          } catch {
            console.warn("[PAYMENT_ORDER_RESERVATION_CLEANUP_FAILED]", {
              orderId: reserved.id,
              errorCode,
            });
          }
          if (err instanceof ApiError) throw err;
          throw new ApiError(
            definite ? 502 : 503,
            "INTERNAL_ERROR",
            definite
              ? "Unable to initialize payment order with gateway."
              : "Payment order status is being confirmed. Please try again shortly."
          );
        }

        if (
          !/^order_[A-Za-z0-9_]+$/.test(gatewayOrder.gatewayOrderId) ||
          gatewayOrder.amountPaise !== reserved.amountPaise ||
          gatewayOrder.currency !== reserved.currency
        ) {
          await deps.repo.failOrderReservation({
            orderId: reserved.id,
            outcome: "unknown",
            errorCode: "provider_response_mismatch",
          });
          throw new ApiError(502, "INTERNAL_ERROR", "Invalid payment order.");
        }

        let finalized;
        try {
          finalized = await deps.repo.finalizeOrderReservation({
            orderId: reserved.id,
            gatewayOrderId: gatewayOrder.gatewayOrderId,
            amountPaise: gatewayOrder.amountPaise,
            currency: gatewayOrder.currency,
          });
        } catch {
          console.warn("[PAYMENT_ORDER_PERSISTENCE_FAILED]", {
            orderId: reserved.id,
            receipt,
            gatewayOrderId: gatewayOrder.gatewayOrderId,
          });
          try {
            await deps.repo.failOrderReservation({
              orderId: reserved.id,
              outcome: "unknown",
              errorCode: "persistence_failed",
            });
          } catch {
            // Lease expiry handles recovery if this also fails.
          }
          throw new ApiError(
            503,
            "INTERNAL_ERROR",
            "Payment order was created but confirmation is delayed. Please try again shortly."
          );
        }

        if (finalized.outcome !== "finalized" || !finalized.order) {
          throw new ApiError(
            409,
            "CONFLICT",
            "Payment order requires manual review. Please contact support."
          );
        }
        order = finalized.order;

        await deps.audit({
          actorId: actor.userId,
          actorRole: "student",
          action: "payment.order.created",
          targetType: "payment_order",
          targetId: order.id,
          metadata: {
            courseId: course.id,
            amountPaise: order.amountPaise,
            gatewayOrderId: order.gatewayOrderId,
            receipt,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        break;
      }
      default: {
        const exhaustive: never = reservation.outcome;
        throw new Error(`Unexpected reservation outcome: ${String(exhaustive)}`);
      }
    }
  } else {
    // Legacy repository fallback used by older mocked unit tests.
    const existingByKey = await deps.repo.getOrderByIdempotencyKey(
      input.idempotencyKey
    );

    if (existingByKey) {
      if (existingByKey.studentId !== actor.userId || existingByKey.courseId !== input.courseId) {
        throw new ApiError(409, "CONFLICT", "Idempotency key conflict.");
      }
      order = existingByKey;
    } else {
      const existingOpen = await deps.repo.getOpenOrderForCourse(
        actor.userId,
        input.courseId
      );

      if (existingOpen) {
        order = existingOpen;
      } else {
        const gatewayOrder = await deps.gateway.createOrder({
          amountPaise: course.pricePaise,
          currency: "INR",
          receipt: `nx_${crypto.randomUUID()}`,
          notes: {
            courseId: course.id,
            studentId: actor.userId,
          },
        });
        if (!/^order_[A-Za-z0-9_]+$/.test(gatewayOrder.gatewayOrderId) ||
            gatewayOrder.amountPaise !== course.pricePaise || gatewayOrder.currency !== "INR") {
          throw new ApiError(502, "INTERNAL_ERROR", "Invalid payment order.");
        }

        order = await deps.repo.createOrder({
          studentId: actor.userId,
          courseId: course.id,
          amountPaise: course.pricePaise,
          currency: "INR",
          idempotencyKey: input.idempotencyKey,
          gatewayOrderId: gatewayOrder.gatewayOrderId,
        });

        await deps.audit({
          actorId: actor.userId,
          actorRole: "student",
          action: "payment.order.created",
          targetType: "payment_order",
          targetId: order.id,
          metadata: {
            courseId: course.id,
            amountPaise: order.amountPaise,
            gatewayOrderId: order.gatewayOrderId,
          },
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
      }
    }
  }

  if (order.status !== "created" || order.amountPaise !== course.pricePaise ||
      order.currency !== "INR" || !order.gatewayOrderId ||
      !/^order_[A-Za-z0-9_]+$/.test(order.gatewayOrderId)) {
    throw new ApiError(409, "CONFLICT", "Order unavailable. Check payment status.");
  }

  const contact = await deps.repo.getStudentContactInfo(actor.userId);
  const prefill: CreatePaymentOrderSession["prefill"] = {};
  if (contact?.fullName?.trim()) prefill.name = contact.fullName.trim();
  if (contact?.email?.trim()) prefill.email = contact.email.trim();
  if (contact?.mobile?.trim()) prefill.contact = contact.mobile.trim();

  return {
    ...order,
    keyId,
    courseTitle: course.title,
    prefill,
  };
}

interface RazorpayWebhookPayload {
  event?: string;
  account_id?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        currency?: string;
        status?: string;
        method?: string;
      };
    };
  };
}

const MAX_INT32 = 2147483647;

function normalizeNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export async function handleRazorpayWebhook(
  rawBody: string,
  signatureHeader: string,
  meta: RequestMeta,
  deps: PaymentsServiceDeps = defaultDeps
): Promise<PaymentWebhookResult> {
  if (!deps.gateway.verifyWebhookSignature(rawBody, signatureHeader)) {
    throw new ApiError(401, "UNAUTHORIZED", "Invalid webhook signature.");
  }

  let parsed: RazorpayWebhookPayload;
  try {
    parsed = JSON.parse(rawBody) as RazorpayWebhookPayload;
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "Malformed webhook JSON payload.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new ApiError(400, "VALIDATION_ERROR", "Malformed webhook JSON payload.");
  }

  const eventType = normalizeNonEmptyString(parsed.event) ?? "unknown";
  const paymentEntity = parsed.payload?.payment?.entity;
  const gatewayPaymentId = normalizeNonEmptyString(paymentEntity?.id);
  const gatewayOrderId = normalizeNonEmptyString(paymentEntity?.order_id);
  const webhookEventId = crypto
    .createHash("sha256")
    .update(`${eventType}:${gatewayPaymentId ?? ""}:${rawBody}`)
    .digest("hex");

  if (eventType !== "payment.captured" && eventType !== "payment.failed") {
    return { processed: false, alreadyProcessed: false, eventType };
  }

  if (!gatewayOrderId) {
    return { processed: false, alreadyProcessed: false, eventType };
  }

  if (!gatewayPaymentId) {
    throw new ApiError(400, "VALIDATION_ERROR", "Webhook payment reference is missing.");
  }

  const rawAmount = paymentEntity?.amount;
  if (
    typeof rawAmount !== "number" ||
    !Number.isInteger(rawAmount) ||
    rawAmount <= 0 ||
    rawAmount > MAX_INT32
  ) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Webhook payment amount is missing or invalid."
    );
  }

  const rawCurrency = normalizeNonEmptyString(paymentEntity?.currency);
  if (!rawCurrency) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Webhook payment currency is missing or invalid."
    );
  }
  const currency = rawCurrency.toUpperCase();

  const sanitizedSummary = {
    eventType,
    gatewayOrderId,
    gatewayPaymentId,
    method: paymentEntity?.method ?? null,
  };

  const result = await deps.repo.processWebhookEvent({
    eventType,
    gatewayOrderId,
    gatewayPaymentId,
    webhookEventId,
    amountPaise: rawAmount,
    currency,
    rawEventSummary: sanitizedSummary,
  });

  switch (result.outcome) {
    case "settled": {
      await deps.audit({
        actorId: result.studentId,
        actorRole: "system_webhook",
        action: "payment.captured.settled",
        targetType: "payment_order",
        targetId: result.orderId,
        metadata: {
          courseId: result.courseId,
          amountPaise: rawAmount,
          gatewayPaymentId,
          enrollmentId: result.enrollmentId,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      if (result.orderId && result.studentId && result.courseId) {
        await emitPaymentSettledEvent(
          {
            orderId: result.orderId,
            transactionId: result.transactionId,
            studentId: result.studentId,
            courseId: result.courseId,
            amountPaise: rawAmount,
          },
          deps.notificationDeps
        );
        if (result.enrollmentId) {
          await emitEnrollmentActivatedEvent(
            {
              enrollmentId: result.enrollmentId,
              studentId: result.studentId,
              courseId: result.courseId,
              occurrenceSuffix: "paid",
            },
            deps.notificationDeps
          );
        }
      }
      return { processed: true, alreadyProcessed: false, eventType };
    }
    case "failed_recorded":
      if (
        result.orderStatus === "failed" &&
        result.orderId &&
        result.studentId &&
        result.courseId
      ) {
        await emitPaymentFailedEvent(
          {
            orderId: result.orderId,
            transactionId: result.transactionId,
            studentId: result.studentId,
            courseId: result.courseId,
          },
          deps.notificationDeps
        );
      }
      return { processed: true, alreadyProcessed: false, eventType };
    case "reconciliation_required": {
      // A distinct captured payment was recorded against an already-paid order.
      // The order and enrollment were not modified; surface for manual review.
      const reason =
        result.reconciliationReason ?? "distinct_capture_on_paid_order";
      console.warn("[PAYMENT_RECONCILIATION_REQUIRED]", {
        orderId: result.orderId,
        gatewayPaymentId,
        transactionId: result.transactionId,
        existingTransactionId: result.existingTransactionId,
        reason,
      });
      await deps.audit({
        actorId: result.studentId,
        actorRole: "system_webhook",
        action: "payment.captured.reconciliation_required",
        targetType: "payment_order",
        targetId: result.orderId,
        metadata: {
          courseId: result.courseId,
          amountPaise: rawAmount,
          currency,
          gatewayPaymentId,
          transactionId: result.transactionId,
          existingTransactionId: result.existingTransactionId,
          reason,
        },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      if (result.orderId) {
        await emitPaymentReconciliationRequiredEvent(
          {
            orderId: result.orderId,
            transactionId: result.transactionId,
            reason,
          },
          deps.notificationDeps
        );
      }
      return { processed: true, alreadyProcessed: false, eventType };
    }
    case "already_processed":
      return { processed: true, alreadyProcessed: true, eventType };
    case "order_not_found":
      throw new ApiError(404, "NOT_FOUND", "Matching payment order not found.");
    case "amount_mismatch":
      throw new ApiError(
        422,
        "UNPROCESSABLE_ENTITY",
        eventType === "payment.captured"
          ? "Captured payment amount does not match the order amount."
          : "Failed payment amount does not match the order amount."
      );
    case "currency_mismatch":
      throw new ApiError(
        422,
        "UNPROCESSABLE_ENTITY",
        "Payment currency does not match the order currency."
      );
    case "invalid_state":
      throw new ApiError(
        409,
        "CONFLICT",
        "Payment event is not valid for the current order state."
      );
    case "conflict":
      throw new ApiError(
        409,
        "CONFLICT",
        "Payment event conflicts with previously recorded payment data."
      );
    case "invalid_payload":
      throw new ApiError(400, "VALIDATION_ERROR", "Webhook payment payload is invalid.");
    default: {
      const exhaustiveCheck: never = result.outcome;
      throw new Error(`Unexpected payment webhook outcome: ${String(exhaustiveCheck)}`);
    }
  }
}

export async function getMyPaymentOrders(
  userId: string,
  deps: PaymentsServiceDeps = defaultDeps
) {
  return deps.repo.listStudentOrders(userId);
}

/**
 * Maps authoritative persisted state to a student-facing display status.
 * Pure function shared by checkout verification and status polling.
 */
export function derivePaymentDisplayStatus(input: {
  orderStatus: PaymentOrderDTO["status"];
  enrollmentStatus: string | null;
  transactions: Pick<PaymentTransactionSummary, "status" | "rawEventSummary">[];
}): PaymentDisplayStatus {
  const { orderStatus, enrollmentStatus, transactions } = input;
  const hasReconciliation = transactions.some(
    (t) => t.rawEventSummary?.reconciliationRequired === true
  );
  const hasCaptured = transactions.some((t) => t.status === "captured");
  const hasFailed = transactions.some((t) => t.status === "failed");
  const isEnrolled = enrollmentStatus === "active" || enrollmentStatus === "completed";

  if (orderStatus === "refunded") return "order_refunded";

  if (orderStatus === "paid") {
    if (isEnrolled) return "enrolled";
    // Paid without an expected active/completed enrollment is an anomaly
    // requiring manual review (including reconciliation-flagged captures).
    return "reconciliation_required";
  }

  if (hasReconciliation || hasCaptured) return "reconciliation_required";
  if (orderStatus === "expired") return "order_expired";
  if (orderStatus === "failed") return "payment_failed";

  // orderStatus === "created"
  if (hasFailed) return "payment_failed";
  return "order_created";
}

async function loadOwnedOrderSnapshot(
  actor: AuthenticatedContext,
  gatewayOrderId: string,
  deps: PaymentsServiceDeps
) {
  const order = await deps.repo.getOrderByGatewayOrderId(gatewayOrderId);
  if (!order) {
    throw new ApiError(404, "NOT_FOUND", "Payment order not found.");
  }
  if (order.studentId !== actor.userId) {
    throw new ApiError(404, "NOT_FOUND", "Payment order not found.");
  }

  const [enrollment, transactions] = await Promise.all([
    deps.repo.getEnrollmentStatus(actor.userId, order.courseId),
    deps.repo.listOrderTransactions(order.id),
  ]);

  const displayStatus = derivePaymentDisplayStatus({
    orderStatus: order.status,
    enrollmentStatus: enrollment?.status ?? null,
    transactions,
  });

  return { order, enrollment, transactions, displayStatus };
}

/**
 * Verifies a Razorpay Checkout response server-side using the
 * server-stored gateway order ID (never the client-returned order ID for
 * signature generation). A valid signature proves the checkout response is
 * authentic; it does NOT activate enrollment. Enrollment activation remains
 * exclusively webhook-driven via the atomic settlement RPC (BUG-017).
 */
export async function verifyCheckoutPayment(
  actor: AuthenticatedContext,
  input: VerifyCheckoutPaymentInput,
  meta: RequestMeta,
  deps: PaymentsServiceDeps = defaultDeps
): Promise<VerifyCheckoutPaymentResult> {
  if (!actor.activeRoles.includes("student")) {
    throw new ApiError(403, "FORBIDDEN", "Student role is required.");
  }

  const order = await deps.repo.getOrderByGatewayOrderId(input.gatewayOrderId);
  if (!order) {
    throw new ApiError(404, "NOT_FOUND", "Payment order not found.");
  }
  if (order.studentId !== actor.userId) {
    throw new ApiError(403, "FORBIDDEN", "Payment order does not belong to the current student.");
  }
  if (!order.gatewayOrderId) {
    throw new ApiError(404, "NOT_FOUND", "Payment order not found.");
  }

  const signatureValid = deps.gateway.verifyCheckoutSignature(
    order.gatewayOrderId,
    input.gatewayPaymentId,
    input.razorpaySignature
  );
  if (!signatureValid) {
    throw new ApiError(401, "UNAUTHORIZED", "Payment verification failed.");
  }

  const [enrollment, transactions] = await Promise.all([
    deps.repo.getEnrollmentStatus(actor.userId, order.courseId),
    deps.repo.listOrderTransactions(order.id),
  ]);
  const displayStatus = derivePaymentDisplayStatus({
    orderStatus: order.status,
    enrollmentStatus: enrollment?.status ?? null,
    transactions,
  });

  await deps.audit({
    actorId: actor.userId,
    actorRole: "student",
    action: "payment.checkout.verified",
    targetType: "payment_order",
    targetId: order.id,
    metadata: {
      courseId: order.courseId,
      gatewayOrderId: order.gatewayOrderId,
      gatewayPaymentId: input.gatewayPaymentId,
      displayStatus,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    verified: true,
    orderId: order.id,
    gatewayOrderId: order.gatewayOrderId,
    gatewayPaymentId: input.gatewayPaymentId,
    courseId: order.courseId,
    orderStatus: order.status,
    displayStatus,
    enrolled: displayStatus === "enrolled",
    enrollmentStatus: enrollment?.status ?? null,
  };
}

/**
 * Returns the current payment/enrollment status for the authenticated
 * student's own order. Used by the checkout UI to poll for authoritative
 * webhook settlement without ever displaying false success.
 */
export async function getPaymentStatus(
  actor: AuthenticatedContext,
  gatewayOrderId: string,
  deps: PaymentsServiceDeps = defaultDeps
): Promise<PaymentStatusSnapshot> {
  if (!actor.activeRoles.includes("student")) {
    throw new ApiError(403, "FORBIDDEN", "Student role is required.");
  }

  const { order, enrollment, displayStatus } = await loadOwnedOrderSnapshot(
    actor,
    gatewayOrderId,
    deps
  );

  return {
    orderId: order.id,
    gatewayOrderId: order.gatewayOrderId,
    courseId: order.courseId,
    amountPaise: order.amountPaise,
    currency: order.currency,
    orderStatus: order.status,
    displayStatus,
    enrolled: displayStatus === "enrolled",
    enrollmentStatus: enrollment?.status ?? null,
    canRetry: ["order_created", "payment_failed", "order_expired"].includes(displayStatus),
    checkedAt: new Date().toISOString(),
  };
}
