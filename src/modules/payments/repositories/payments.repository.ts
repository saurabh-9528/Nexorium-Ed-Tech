import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  ClaimRecoveryResult,
  FinalizeOrderReservationResult,
  PaymentOrderDTO,
  PaymentOrderGatewayStatus,
  PaymentOrderStatus,
  PaymentTransactionSummary,
  PaymentWebhookOutcome,
  PaymentWebhookProcessingResult,
  ProcessPaymentWebhookParams,
  ReserveOrderOutcome,
  ReserveOrderResult,
} from "@/modules/payments/types/payments.types";

const VALID_WEBHOOK_OUTCOMES: readonly PaymentWebhookOutcome[] = [
  "settled",
  "failed_recorded",
  "reconciliation_required",
  "already_processed",
  "order_not_found",
  "amount_mismatch",
  "currency_mismatch",
  "invalid_state",
  "conflict",
  "invalid_payload",
];

function mapNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function mapWebhookProcessingResult(
  row: Record<string, unknown>
): PaymentWebhookProcessingResult {
  const outcome = row.outcome;
  if (
    typeof outcome !== "string" ||
    !(VALID_WEBHOOK_OUTCOMES as readonly string[]).includes(outcome)
  ) {
    throw new Error("Atomic payment webhook processing returned an unknown outcome.");
  }

  return {
    outcome: outcome as PaymentWebhookOutcome,
    orderId: mapNullableString(row.order_id),
    studentId: mapNullableString(row.student_id),
    courseId: mapNullableString(row.course_id),
    orderStatus: mapNullableString(row.order_status),
    transactionId: mapNullableString(row.transaction_id),
    existingTransactionId: mapNullableString(row.existing_transaction_id),
    reconciliationReason: mapNullableString(row.reason),
    enrollmentId: mapNullableString(row.enrollment_id),
    enrollmentStatus: mapNullableString(row.enrollment_status),
    alreadyProcessed: Boolean(row.already_processed),
  };
}

function mapOrderRow(row: Record<string, unknown>): PaymentOrderDTO {
  return {
    id: row.id as string,
    studentId: row.student_id as string,
    courseId: row.course_id as string,
    amountPaise: Number(row.amount_paise),
    currency: row.currency as string,
    idempotencyKey: row.idempotency_key as string,
    gatewayOrderId: (row.gateway_order_id as string | null) ?? null,
    status: row.status as PaymentOrderStatus,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    receipt: (row.receipt as string | null | undefined) ?? null,
    gatewayStatus: (row.gateway_status as PaymentOrderGatewayStatus | null | undefined) ?? null,
    reservationExpiresAt: (row.reservation_expires_at as string | null | undefined) ?? null,
    lastErrorCode: (row.last_error_code as string | null | undefined) ?? null,
  };
}

export interface PaymentsRepository {
  getCoursePricingInfo(courseId: string): Promise<{
    id: string;
    title: string;
    status: string;
    pricePaise: number;
    requiresVerifiedStudent: boolean;
  } | null>;
  getStudentVerificationStatus(userId: string): Promise<string | null>;
  hasActiveOrCompletedEnrollment(studentId: string, courseId: string): Promise<boolean>;
  getOrderByIdempotencyKey(idempotencyKey: string): Promise<PaymentOrderDTO | null>;
  getOpenOrderForCourse(
    studentId: string,
    courseId: string
  ): Promise<PaymentOrderDTO | null>;
  createOrder(params: {
    studentId: string;
    courseId: string;
    amountPaise: number;
    currency: string;
    idempotencyKey: string;
    gatewayOrderId: string;
  }): Promise<PaymentOrderDTO>;
  reserveOrder?(params: {
    studentId: string;
    courseId: string;
    amountPaise: number;
    currency: string;
    idempotencyKey: string;
    leaseSeconds?: number;
    maxOrderAgeSeconds?: number;
  }): Promise<ReserveOrderResult>;
  finalizeOrderReservation?(params: {
    orderId: string;
    gatewayOrderId: string;
    amountPaise: number;
    currency: string;
  }): Promise<FinalizeOrderReservationResult>;
  failOrderReservation?(params: {
    orderId: string;
    outcome: "failed_definite" | "unknown";
    errorCode?: string | null;
  }): Promise<void>;
  claimOrderRecovery?(params: {
    orderId: string;
    leaseSeconds?: number;
  }): Promise<ClaimRecoveryResult>;
  processWebhookEvent(
    params: ProcessPaymentWebhookParams
  ): Promise<PaymentWebhookProcessingResult>;
  listStudentOrders(studentId: string): Promise<PaymentOrderDTO[]>;
  /** Public, non-sensitive student contact details for Razorpay prefill. */
  getStudentContactInfo(userId: string): Promise<{
    fullName: string | null;
    email: string | null;
    mobile: string | null;
  } | null>;
  getOrderByGatewayOrderId(
    gatewayOrderId: string
  ): Promise<PaymentOrderDTO | null>;
  getEnrollmentStatus(
    studentId: string,
    courseId: string
  ): Promise<{ id: string; status: string } | null>;
  listOrderTransactions(
    orderId: string
  ): Promise<PaymentTransactionSummary[]>;
}

export class SupabasePaymentsRepository implements PaymentsRepository {
  async getCoursePricingInfo(courseId: string) {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("courses")
      .select("id, title, status, price_paise, requires_verified_student")
      .eq("id", courseId)
      .maybeSingle();
    if (error) throw new Error("Payment lookup failed.");

    if (!data) return null;
    return {
      id: data.id as string,
      title: data.title as string,
      status: data.status as string,
      pricePaise: Number(data.price_paise),
      requiresVerifiedStudent: Boolean(data.requires_verified_student),
    };
  }

  async getStudentVerificationStatus(userId: string): Promise<string | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("student_profiles")
      .select("verification_status")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw new Error("Payment lookup failed.");

    return (data?.verification_status as string | undefined) ?? null;
  }

  async hasActiveOrCompletedEnrollment(
    studentId: string,
    courseId: string
  ): Promise<boolean> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("enrollments")
      .select("id")
      .eq("student_id", studentId)
      .eq("course_id", courseId)
      .in("status", ["active", "completed"])
      .maybeSingle();
    if (error) throw new Error("Payment lookup failed.");

    return Boolean(data);
  }

  async getOrderByIdempotencyKey(
    idempotencyKey: string
  ): Promise<PaymentOrderDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("payment_orders")
      .select("*")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (error) throw new Error("Payment lookup failed.");

    return data ? mapOrderRow(data as Record<string, unknown>) : null;
  }

  async getOpenOrderForCourse(
    studentId: string,
    courseId: string
  ): Promise<PaymentOrderDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("payment_orders")
      .select("*")
      .eq("student_id", studentId)
      .eq("course_id", courseId)
      .eq("status", "created")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error("Payment lookup failed.");

    return data ? mapOrderRow(data as Record<string, unknown>) : null;
  }

  async createOrder(params: {
    studentId: string;
    courseId: string;
    amountPaise: number;
    currency: string;
    idempotencyKey: string;
    gatewayOrderId: string;
  }): Promise<PaymentOrderDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("payment_orders")
      .insert({
        student_id: params.studentId,
        course_id: params.courseId,
        amount_paise: params.amountPaise,
        currency: params.currency,
        idempotency_key: params.idempotencyKey,
        gateway_order_id: params.gatewayOrderId,
        status: "created",
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create payment order: ${error?.message ?? "unknown"}`);
    }
    return mapOrderRow(data as Record<string, unknown>);
  }

  async reserveOrder(params: {
    studentId: string;
    courseId: string;
    amountPaise: number;
    currency: string;
    idempotencyKey: string;
    leaseSeconds?: number;
    maxOrderAgeSeconds?: number;
  }): Promise<ReserveOrderResult> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.rpc("reserve_payment_order", {
      p_student_id: params.studentId,
      p_course_id: params.courseId,
      p_amount_paise: params.amountPaise,
      p_currency: params.currency,
      p_idempotency_key: params.idempotencyKey,
      p_lease_seconds: params.leaseSeconds ?? 60,
      p_max_order_age_seconds: params.maxOrderAgeSeconds ?? 86_400,
    });

    if (error || !data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Payment order reservation failed.", { cause: error });
    }
    const row = data as Record<string, unknown>;
    return {
      outcome: row.outcome as ReserveOrderOutcome,
      order:
        row.order && typeof row.order === "object" && !Array.isArray(row.order)
          ? mapOrderRow(row.order as Record<string, unknown>)
          : null,
      enrollmentStatus: mapNullableString(row.enrollment_status),
    };
  }

  async finalizeOrderReservation(params: {
    orderId: string;
    gatewayOrderId: string;
    amountPaise: number;
    currency: string;
  }): Promise<FinalizeOrderReservationResult> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.rpc("finalize_payment_order_reservation", {
      p_order_id: params.orderId,
      p_gateway_order_id: params.gatewayOrderId,
      p_amount_paise: params.amountPaise,
      p_currency: params.currency,
    });

    if (error || !data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Payment order finalization failed.", { cause: error });
    }
    const row = data as Record<string, unknown>;
    return {
      outcome: row.outcome as FinalizeOrderReservationResult["outcome"],
      order:
        row.order && typeof row.order === "object" && !Array.isArray(row.order)
          ? mapOrderRow(row.order as Record<string, unknown>)
          : null,
    };
  }

  async failOrderReservation(params: {
    orderId: string;
    outcome: "failed_definite" | "unknown";
    errorCode?: string | null;
  }): Promise<void> {
    const admin = getSupabaseAdminClient();
    const { error } = await admin.rpc("fail_payment_order_reservation", {
      p_order_id: params.orderId,
      p_outcome: params.outcome,
      p_error_code: params.errorCode ?? null,
    });
    if (error) {
      throw new Error("Payment order reservation status update failed.", {
        cause: error,
      });
    }
  }

  async claimOrderRecovery(params: {
    orderId: string;
    leaseSeconds?: number;
  }): Promise<ClaimRecoveryResult> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.rpc("claim_payment_order_recovery", {
      p_order_id: params.orderId,
      p_lease_seconds: params.leaseSeconds ?? 60,
    });
    if (error || !data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Payment order recovery claim failed.", { cause: error });
    }
    const row = data as Record<string, unknown>;
    return {
      claimed: Boolean(row.claimed),
      order:
        row.order && typeof row.order === "object" && !Array.isArray(row.order)
          ? mapOrderRow(row.order as Record<string, unknown>)
          : null,
    };
  }

  async processWebhookEvent(
    params: ProcessPaymentWebhookParams
  ): Promise<PaymentWebhookProcessingResult> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.rpc("process_razorpay_payment_webhook", {
      p_event_type: params.eventType,
      p_gateway_order_id: params.gatewayOrderId,
      p_gateway_payment_id: params.gatewayPaymentId,
      p_webhook_event_id: params.webhookEventId,
      p_amount_paise: params.amountPaise,
      p_currency: params.currency,
      p_raw_event_summary: params.rawEventSummary,
    });

    if (error) {
      throw new Error("Atomic payment webhook processing failed.", {
        cause: error,
      });
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Atomic payment webhook processing returned invalid data.");
    }

    return mapWebhookProcessingResult(data as Record<string, unknown>);
  }

  async listStudentOrders(studentId: string): Promise<PaymentOrderDTO[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("payment_orders")
      .select("*")
      .eq("student_id", studentId)
      .order("created_at", { ascending: false });

    if (error) {
      throw new Error(`Failed to list payment orders: ${error.message}`);
    }
    return (data ?? []).map((r) => mapOrderRow(r as Record<string, unknown>));
  }

  async getStudentContactInfo(userId: string) {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("profiles")
      .select("full_name, email, mobile")
      .eq("id", userId)
      .maybeSingle();
    if (error) throw new Error("Payment lookup failed.");

    if (!data) return null;
    return {
      fullName: (data.full_name as string | null) ?? null,
      email: (data.email as string | null) ?? null,
      mobile: (data.mobile as string | null) ?? null,
    };
  }

  async getOrderByGatewayOrderId(
    gatewayOrderId: string
  ): Promise<PaymentOrderDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("payment_orders")
      .select("*")
      .eq("gateway_order_id", gatewayOrderId)
      .maybeSingle();
    if (error) throw new Error("Payment lookup failed.");

    return data ? mapOrderRow(data as Record<string, unknown>) : null;
  }

  async getEnrollmentStatus(
    studentId: string,
    courseId: string
  ): Promise<{ id: string; status: string } | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("enrollments")
      .select("id, status")
      .eq("student_id", studentId)
      .eq("course_id", courseId)
      .maybeSingle();
    if (error) throw new Error("Payment lookup failed.");

    if (!data) return null;
    return { id: data.id as string, status: data.status as string };
  }

  async listOrderTransactions(
    orderId: string
  ): Promise<PaymentTransactionSummary[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("payment_transactions")
      .select("id, gateway_payment_id, amount_paise, status, raw_event_summary")
      .eq("order_id", orderId)
      .order("created_at", { ascending: true });

    if (error) {
      throw new Error(`Failed to list payment transactions: ${error.message}`);
    }
    return (data ?? []).map((r) => {
      const row = r as Record<string, unknown>;
      const summary = row.raw_event_summary;
      return {
        id: row.id as string,
        gatewayPaymentId: (row.gateway_payment_id as string | null) ?? null,
        amountPaise: Number(row.amount_paise),
        status: row.status as PaymentTransactionSummary["status"],
        rawEventSummary:
          summary && typeof summary === "object" && !Array.isArray(summary)
            ? (summary as Record<string, unknown>)
            : {},
      };
    });
  }
}

export const defaultPaymentsRepository = new SupabasePaymentsRepository();
