import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  PaymentOrderDTO,
  PaymentOrderStatus,
  PaymentTransactionDTO,
  PaymentTransactionStatus,
} from "@/modules/payments/types/payments.types";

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
  };
}

function mapTransactionRow(row: Record<string, unknown>): PaymentTransactionDTO {
  return {
    id: row.id as string,
    orderId: row.order_id as string,
    gatewayPaymentId: (row.gateway_payment_id as string | null) ?? null,
    webhookEventId: (row.webhook_event_id as string | null) ?? null,
    amountPaise: Number(row.amount_paise),
    status: row.status as PaymentTransactionStatus,
    signatureVerified: Boolean(row.signature_verified),
    createdAt: row.created_at as string,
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
  getOrderByGatewayOrderId(gatewayOrderId: string): Promise<PaymentOrderDTO | null>;
  createOrder(params: {
    studentId: string;
    courseId: string;
    amountPaise: number;
    currency: string;
    idempotencyKey: string;
    gatewayOrderId: string;
  }): Promise<PaymentOrderDTO>;
  updateOrderStatus(orderId: string, status: PaymentOrderStatus): Promise<PaymentOrderDTO>;
  findTransactionByEventOrPaymentId(
    webhookEventId: string | null,
    gatewayPaymentId: string | null
  ): Promise<PaymentTransactionDTO | null>;
  recordTransaction(params: {
    orderId: string;
    gatewayPaymentId: string | null;
    webhookEventId: string | null;
    amountPaise: number;
    status: PaymentTransactionStatus;
    signatureVerified: boolean;
    rawEventSummary: Record<string, unknown>;
  }): Promise<PaymentTransactionDTO>;
  activateEnrollmentFromPayment(studentId: string, courseId: string): Promise<void>;
  listStudentOrders(studentId: string): Promise<PaymentOrderDTO[]>;
}

export class SupabasePaymentsRepository implements PaymentsRepository {
  async getCoursePricingInfo(courseId: string) {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("courses")
      .select("id, title, status, price_paise, requires_verified_student")
      .eq("id", courseId)
      .maybeSingle();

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
    const { data } = await admin
      .from("student_profiles")
      .select("verification_status")
      .eq("user_id", userId)
      .maybeSingle();

    return (data?.verification_status as string | undefined) ?? null;
  }

  async hasActiveOrCompletedEnrollment(
    studentId: string,
    courseId: string
  ): Promise<boolean> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("enrollments")
      .select("id")
      .eq("student_id", studentId)
      .eq("course_id", courseId)
      .in("status", ["active", "completed"])
      .maybeSingle();

    return Boolean(data);
  }

  async getOrderByIdempotencyKey(
    idempotencyKey: string
  ): Promise<PaymentOrderDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("payment_orders")
      .select("*")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();

    return data ? mapOrderRow(data as Record<string, unknown>) : null;
  }

  async getOpenOrderForCourse(
    studentId: string,
    courseId: string
  ): Promise<PaymentOrderDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("payment_orders")
      .select("*")
      .eq("student_id", studentId)
      .eq("course_id", courseId)
      .eq("status", "created")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    return data ? mapOrderRow(data as Record<string, unknown>) : null;
  }

  async getOrderByGatewayOrderId(
    gatewayOrderId: string
  ): Promise<PaymentOrderDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("payment_orders")
      .select("*")
      .eq("gateway_order_id", gatewayOrderId)
      .maybeSingle();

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

  async updateOrderStatus(
    orderId: string,
    status: PaymentOrderStatus
  ): Promise<PaymentOrderDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("payment_orders")
      .update({ status })
      .eq("id", orderId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to update payment order: ${error?.message ?? "unknown"}`);
    }
    return mapOrderRow(data as Record<string, unknown>);
  }

  async findTransactionByEventOrPaymentId(
    webhookEventId: string | null,
    gatewayPaymentId: string | null
  ): Promise<PaymentTransactionDTO | null> {
    const admin = getSupabaseAdminClient();
    if (webhookEventId) {
      const { data } = await admin
        .from("payment_transactions")
        .select("*")
        .eq("webhook_event_id", webhookEventId)
        .maybeSingle();
      if (data) return mapTransactionRow(data as Record<string, unknown>);
    }
    if (gatewayPaymentId) {
      const { data } = await admin
        .from("payment_transactions")
        .select("*")
        .eq("gateway_payment_id", gatewayPaymentId)
        .maybeSingle();
      if (data) return mapTransactionRow(data as Record<string, unknown>);
    }
    return null;
  }

  async recordTransaction(params: {
    orderId: string;
    gatewayPaymentId: string | null;
    webhookEventId: string | null;
    amountPaise: number;
    status: PaymentTransactionStatus;
    signatureVerified: boolean;
    rawEventSummary: Record<string, unknown>;
  }): Promise<PaymentTransactionDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("payment_transactions")
      .insert({
        order_id: params.orderId,
        gateway_payment_id: params.gatewayPaymentId,
        webhook_event_id: params.webhookEventId,
        amount_paise: params.amountPaise,
        status: params.status,
        signature_verified: params.signatureVerified,
        raw_event_summary: params.rawEventSummary,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to record transaction: ${error?.message ?? "unknown"}`);
    }
    return mapTransactionRow(data as Record<string, unknown>);
  }

  async activateEnrollmentFromPayment(
    studentId: string,
    courseId: string
  ): Promise<void> {
    const admin = getSupabaseAdminClient();
    const { error } = await admin.from("enrollments").upsert(
      {
        student_id: studentId,
        course_id: courseId,
        status: "active",
      },
      { onConflict: "student_id,course_id" }
    );

    if (error) {
      throw new Error(`Failed to activate paid enrollment: ${error.message}`);
    }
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
}

export const defaultPaymentsRepository = new SupabasePaymentsRepository();
