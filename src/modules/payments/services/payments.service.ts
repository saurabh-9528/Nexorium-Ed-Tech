import "server-only";
import crypto from "node:crypto";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import { getPaymentGatewayProvider } from "@/shared/lib/payments/razorpay.adapter";
import type { PaymentGatewayProvider } from "@/shared/lib/payments/types";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultPaymentsRepository,
  type PaymentsRepository,
} from "@/modules/payments/repositories/payments.repository";
import type { CreatePaymentOrderInput } from "@/modules/payments/schemas/payments.schema";

export interface PaymentsServiceDeps {
  repo: PaymentsRepository;
  gateway: PaymentGatewayProvider;
  audit: typeof writeAuditLog;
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

  // Idempotency check by key
  const existingByKey = await deps.repo.getOrderByIdempotencyKey(
    input.idempotencyKey
  );
  if (existingByKey) {
    if (existingByKey.studentId !== actor.userId) {
      throw new ApiError(409, "CONFLICT", "Idempotency key conflict.");
    }
    return existingByKey;
  }

  // Reuse open 'created' order for same student + course
  const existingOpen = await deps.repo.getOpenOrderForCourse(
    actor.userId,
    input.courseId
  );
  if (existingOpen) {
    return existingOpen;
  }

  // Authoritative server-side amount (never from client)
  const gatewayOrder = await deps.gateway.createOrder({
    amountPaise: course.pricePaise,
    currency: "INR",
    receipt: `nx_${course.id.slice(0, 8)}_${Date.now()}`,
    notes: {
      courseId: course.id,
      studentId: actor.userId,
    },
  });

  const order = await deps.repo.createOrder({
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

  return order;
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
        status?: string;
        method?: string;
      };
    };
  };
}

export async function handleRazorpayWebhook(
  rawBody: string,
  signatureHeader: string,
  meta: RequestMeta,
  deps: PaymentsServiceDeps = defaultDeps
) {
  if (!deps.gateway.verifyWebhookSignature(rawBody, signatureHeader)) {
    throw new ApiError(401, "UNAUTHORIZED", "Invalid webhook signature.");
  }

  let parsed: RazorpayWebhookPayload;
  try {
    parsed = JSON.parse(rawBody) as RazorpayWebhookPayload;
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "Malformed webhook JSON payload.");
  }

  const eventType = parsed.event ?? "unknown";
  const paymentEntity = parsed.payload?.payment?.entity;
  const gatewayPaymentId = paymentEntity?.id ?? null;
  const gatewayOrderId = paymentEntity?.order_id ?? null;
  const webhookEventId = crypto
    .createHash("sha256")
    .update(`${eventType}:${gatewayPaymentId ?? ""}:${rawBody}`)
    .digest("hex");

  const existingTx = await deps.repo.findTransactionByEventOrPaymentId(
    webhookEventId,
    gatewayPaymentId
  );
  if (existingTx) {
    return { processed: true, alreadyProcessed: true, eventType };
  }

  if (!gatewayOrderId) {
    return { processed: false, alreadyProcessed: false, eventType };
  }

  const order = await deps.repo.getOrderByGatewayOrderId(gatewayOrderId);
  if (!order) {
    throw new ApiError(404, "NOT_FOUND", "Matching payment order not found.");
  }

  const capturedAmount = Number(paymentEntity?.amount ?? order.amountPaise);
  const sanitizedSummary = {
    eventType,
    gatewayOrderId,
    gatewayPaymentId,
    method: paymentEntity?.method ?? null,
  };

  if (eventType === "payment.captured") {
    if (capturedAmount < order.amountPaise) {
      throw new ApiError(
        422,
        "UNPROCESSABLE_ENTITY",
        "Captured payment amount is less than the order amount."
      );
    }

    await deps.repo.recordTransaction({
      orderId: order.id,
      gatewayPaymentId,
      webhookEventId,
      amountPaise: capturedAmount,
      status: "captured",
      signatureVerified: true,
      rawEventSummary: sanitizedSummary,
    });

    await deps.repo.updateOrderStatus(order.id, "paid");
    await deps.repo.activateEnrollmentFromPayment(order.studentId, order.courseId);

    await deps.audit({
      actorId: order.studentId,
      actorRole: "system_webhook",
      action: "payment.captured.settled",
      targetType: "payment_order",
      targetId: order.id,
      metadata: {
        courseId: order.courseId,
        amountPaise: capturedAmount,
        gatewayPaymentId,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return { processed: true, alreadyProcessed: false, eventType };
  }

  if (eventType === "payment.failed") {
    await deps.repo.recordTransaction({
      orderId: order.id,
      gatewayPaymentId,
      webhookEventId,
      amountPaise: capturedAmount,
      status: "failed",
      signatureVerified: true,
      rawEventSummary: sanitizedSummary,
    });

    if (order.status === "created") {
      await deps.repo.updateOrderStatus(order.id, "failed");
    }

    return { processed: true, alreadyProcessed: false, eventType };
  }

  return { processed: false, alreadyProcessed: false, eventType };
}

export async function getMyPaymentOrders(
  userId: string,
  deps: PaymentsServiceDeps = defaultDeps
) {
  return deps.repo.listStudentOrders(userId);
}
