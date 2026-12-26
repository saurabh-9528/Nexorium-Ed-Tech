export type PaymentOrderStatus =
  | "created"
  | "paid"
  | "failed"
  | "expired"
  | "refunded";

export type PaymentTransactionStatus = "captured" | "failed" | "refunded";

export type PaymentWebhookEventType = "payment.captured" | "payment.failed";

export type PaymentWebhookOutcome =
  | "settled"
  | "failed_recorded"
  | "reconciliation_required"
  | "already_processed"
  | "order_not_found"
  | "amount_mismatch"
  | "currency_mismatch"
  | "invalid_state"
  | "conflict"
  | "invalid_payload";

export type PaymentOrderGatewayStatus =
  | "reserving"
  | "ready"
  | "unknown"
  | "failed_definite";

export type ReserveOrderOutcome =
  | "reserved"
  | "reuse_existing"
  | "reservation_in_progress"
  | "recovery_required"
  | "already_enrolled"
  | "already_paid"
  | "idempotency_conflict"
  | "idempotency_key_exhausted"
  | "invalid_state"
  | "invalid_payload";

export interface ReserveOrderResult {
  outcome: ReserveOrderOutcome;
  order: PaymentOrderDTO | null;
  enrollmentStatus: string | null;
}

export interface FinalizeOrderReservationResult {
  outcome:
    | "finalized"
    | "order_not_found"
    | "conflict"
    | "amount_mismatch"
    | "currency_mismatch"
    | "invalid_payload";
  order: PaymentOrderDTO | null;
}

export interface ClaimRecoveryResult {
  claimed: boolean;
  order: PaymentOrderDTO | null;
}

export interface PaymentOrderDTO {
  id: string;
  studentId: string;
  courseId: string;
  amountPaise: number;
  currency: string;
  idempotencyKey: string;
  gatewayOrderId: string | null;
  status: PaymentOrderStatus;
  createdAt: string;
  updatedAt: string;
  receipt?: string | null;
  gatewayStatus?: PaymentOrderGatewayStatus | null;
  reservationExpiresAt?: string | null;
  lastErrorCode?: string | null;
}

export interface PaymentTransactionDTO {
  id: string;
  orderId: string;
  gatewayPaymentId: string | null;
  webhookEventId: string | null;
  amountPaise: number;
  status: PaymentTransactionStatus;
  signatureVerified: boolean;
  createdAt: string;
}

export interface ProcessPaymentWebhookParams {
  eventType: PaymentWebhookEventType;
  gatewayOrderId: string;
  gatewayPaymentId: string | null;
  webhookEventId: string;
  amountPaise: number;
  currency: string;
  rawEventSummary: Record<string, unknown>;
}

export interface PaymentWebhookProcessingResult {
  outcome: PaymentWebhookOutcome;
  orderId: string | null;
  studentId: string | null;
  courseId: string | null;
  orderStatus: string | null;
  transactionId: string | null;
  /** First captured transaction already on file when a distinct second capture is recorded. */
  existingTransactionId: string | null;
  /** Machine-readable reason when outcome is reconciliation_required. */
  reconciliationReason: string | null;
  enrollmentId: string | null;
  enrollmentStatus: string | null;
  alreadyProcessed: boolean;
}

export interface PaymentWebhookResult {
  processed: boolean;
  alreadyProcessed: boolean;
  eventType: string;
}

/** Server display status derived from authoritative order/enrollment/ledger state. */
export type PaymentDisplayStatus =
  | "order_created"
  | "verification_pending"
  | "enrolled"
  | "payment_failed"
  | "reconciliation_required"
  | "order_expired"
  | "order_refunded";

export interface PaymentPrefill {
  name?: string;
  email?: string;
  contact?: string;
}

/**
 * Enriched response for POST /api/v1/payments/orders. Extends the stored
 * order with public checkout inputs only (public Key ID, course title,
 * optional customer prefill). Secrets are never included.
 */
export interface CreatePaymentOrderSession extends PaymentOrderDTO {
  keyId: string;
  courseTitle: string;
  prefill: PaymentPrefill;
}

export interface VerifyCheckoutPaymentInput {
  gatewayOrderId: string;
  gatewayPaymentId: string;
  razorpaySignature: string;
}

/**
 * Result of server-side checkout signature verification. This confirms the
 * checkout response is authentic; it does NOT by itself prove capture or
 * enrollment. Enrollment is activated only by webhook settlement.
 */
export interface VerifyCheckoutPaymentResult {
  verified: true;
  orderId: string;
  gatewayOrderId: string;
  gatewayPaymentId: string;
  courseId: string;
  orderStatus: PaymentOrderStatus;
  displayStatus: PaymentDisplayStatus;
  enrolled: boolean;
  enrollmentStatus: string | null;
}

export interface PaymentStatusSnapshot {
  orderId: string;
  gatewayOrderId: string | null;
  courseId: string;
  amountPaise: number;
  currency: string;
  orderStatus: PaymentOrderStatus;
  displayStatus: PaymentDisplayStatus;
  enrolled: boolean;
  enrollmentStatus: string | null;
  canRetry: boolean;
  checkedAt: string;
}

export interface PaymentTransactionSummary {
  id: string;
  gatewayPaymentId: string | null;
  amountPaise: number;
  status: PaymentTransactionStatus;
  rawEventSummary: Record<string, unknown>;
}
