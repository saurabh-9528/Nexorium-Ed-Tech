import { describe, expect, it } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createCoursePaymentOrder } from "@/modules/payments/services/payments.service";
import type { PaymentsRepository } from "@/modules/payments/repositories/payments.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import { GatewayOrderError, type GatewayOrderInput, type GatewayOrderResult, type PaymentGatewayProvider } from "@/shared/lib/payments/types";
import type {
  ClaimRecoveryResult,
  FinalizeOrderReservationResult,
  PaymentOrderDTO,
  PaymentOrderGatewayStatus,
  PaymentOrderStatus,
  ReserveOrderOutcome,
  ReserveOrderResult,
} from "@/modules/payments/types/payments.types";

const TEST_DATABASE_URL = process.env.NEXORIUM_TEST_DATABASE_URL?.trim();
const PSQL_PATH = process.env.NEXORIUM_PSQL_PATH?.trim() || "psql";
const PSQL_ARGS = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"];
const meta = { ipAddress: "127.0.0.1", userAgent: "vitest-service-db" };

function sqlStr(value: string | null | undefined): string {
  if (value === null || value === undefined) return "NULL";
  return `'${value.replace(/'/g, "''")}'`;
}

function execSql(sql: string): string {
  const res = spawnSync(PSQL_PATH, [...PSQL_ARGS, TEST_DATABASE_URL!], {
    input: sql,
    encoding: "utf8",
  });
  if (res.status !== 0) {
    throw new Error(`psql failed (${res.status}): ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

function execSqlAsync(sql: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(PSQL_PATH, [...PSQL_ARGS, TEST_DATABASE_URL!], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (status) => {
      if (status !== 0) reject(new Error(`psql failed (${status}): ${stderr || stdout}`));
      else resolve(stdout.trim());
    });
    child.stdin.write(sql);
    child.stdin.end();
  });
}

function mapOrder(row: Record<string, unknown> | null | undefined): PaymentOrderDTO | null {
  if (!row) return null;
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
    receipt: (row.receipt as string | null) ?? null,
    gatewayStatus: (row.gateway_status as PaymentOrderGatewayStatus | null) ?? null,
    reservationExpiresAt: (row.reservation_expires_at as string | null) ?? null,
    lastErrorCode: (row.last_error_code as string | null) ?? null,
  };
}

function makePgBackedRepo(): PaymentsRepository {
  return {
    async getCoursePricingInfo(courseId) {
      const out = await execSqlAsync(`
        SELECT jsonb_build_object(
          'id', id, 'title', title, 'status', status,
          'pricePaise', price_paise, 'requiresVerifiedStudent', requires_verified_student
        )::text FROM public.courses WHERE id = ${sqlStr(courseId)}::uuid;
      `);
      return out ? JSON.parse(out) : null;
    },
    async getStudentVerificationStatus() {
      return "verified";
    },
    async hasActiveOrCompletedEnrollment(studentId, courseId) {
      const out = await execSqlAsync(`
        SELECT count(*) FROM public.enrollments
        WHERE student_id = ${sqlStr(studentId)}::uuid
          AND course_id = ${sqlStr(courseId)}::uuid
          AND status IN ('active', 'completed');
      `);
      return Number(out) > 0;
    },
    async getOrderByIdempotencyKey() {
      return null;
    },
    async getOpenOrderForCourse() {
      return null;
    },
    async createOrder() {
      throw new Error("Should use reserveOrder RPC");
    },
    async reserveOrder(params): Promise<ReserveOrderResult> {
      const out = await execSqlAsync(`
        SELECT public.reserve_payment_order(
          ${sqlStr(params.studentId)}::uuid,
          ${sqlStr(params.courseId)}::uuid,
          ${params.amountPaise},
          ${sqlStr(params.currency)},
          ${sqlStr(params.idempotencyKey)},
          ${params.leaseSeconds ?? 60},
          ${params.maxOrderAgeSeconds ?? 86400}
        )::text;
      `);
      const parsed = JSON.parse(out) as { outcome: ReserveOrderOutcome; order?: Record<string, unknown>; enrollment_status?: string };
      return {
        outcome: parsed.outcome,
        order: mapOrder(parsed.order),
        enrollmentStatus: parsed.enrollment_status ?? null,
      };
    },
    async finalizeOrderReservation(params): Promise<FinalizeOrderReservationResult> {
      const out = await execSqlAsync(`
        SELECT public.finalize_payment_order_reservation(
          ${sqlStr(params.orderId)}::uuid,
          ${sqlStr(params.gatewayOrderId)},
          ${params.amountPaise},
          ${sqlStr(params.currency)}
        )::text;
      `);
      const parsed = JSON.parse(out) as { outcome: FinalizeOrderReservationResult["outcome"]; order?: Record<string, unknown> };
      return { outcome: parsed.outcome, order: mapOrder(parsed.order) };
    },
    async failOrderReservation(params): Promise<void> {
      await execSqlAsync(`
        SELECT public.fail_payment_order_reservation(
          ${sqlStr(params.orderId)}::uuid,
          ${sqlStr(params.outcome)},
          ${sqlStr(params.errorCode ?? null)}
        );
      `);
    },
    async claimOrderRecovery(params): Promise<ClaimRecoveryResult> {
      const out = await execSqlAsync(`
        SELECT public.claim_payment_order_recovery(
          ${sqlStr(params.orderId)}::uuid,
          ${params.leaseSeconds ?? 60}
        )::text;
      `);
      const parsed = JSON.parse(out) as { claimed: boolean; order?: Record<string, unknown> };
      return { claimed: parsed.claimed, order: mapOrder(parsed.order) };
    },
    async processWebhookEvent() {
      throw new Error("Unused");
    },
    async listStudentOrders() {
      return [];
    },
    async getStudentContactInfo() {
      return { fullName: "Test Student", email: "student@test.nexorium.in", mobile: "+919999999999" };
    },
    async getOrderByGatewayOrderId() {
      return null;
    },
    async getEnrollmentStatus() {
      return null;
    },
    async listOrderTransactions() {
      return [];
    },
  };
}

function makeFixture(pricePaise = 199900) {
  const studentId = randomUUID();
  const instructorId = randomUUID();
  const courseId = randomUUID();
  execSql(`
    INSERT INTO auth.users (id, email) VALUES
      (${sqlStr(studentId)}, ${sqlStr(`s_${studentId.slice(0, 8)}@test.nexorium.in`)}),
      (${sqlStr(instructorId)}, ${sqlStr(`i_${instructorId.slice(0, 8)}@test.nexorium.in`)});
    INSERT INTO public.courses (id, title, slug, description, instructor_id, price_paise, status, requires_verified_student)
    VALUES (${sqlStr(courseId)}, 'Service Concurrency Course', ${sqlStr(`sc-${courseId.slice(0, 8)}`)}, 'Course', ${sqlStr(instructorId)}, ${pricePaise}, 'published', false);
  `);
  const actor: AuthenticatedContext = {
    userId: studentId,
    email: `s_${studentId.slice(0, 8)}@test.nexorium.in`,
    profile: {
      id: studentId,
      email: `s_${studentId.slice(0, 8)}@test.nexorium.in`,
      fullName: "Test Student",
      mobile: "+919999999999",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: randomUUID(), userId: studentId, role: "student", collegeId: null }],
    activeRoles: ["student"],
    partnerCollegeId: null,
  };
  return { studentId, instructorId, courseId, pricePaise, actor };
}

function makeSimulatedGateway(options?: {
  delayMs?: number;
  createImpl?: (input: GatewayOrderInput) => Promise<GatewayOrderResult>;
  lookupImpl?: (receipt: string) => Promise<GatewayOrderResult | null>;
}) {
  const ordersByReceipt = new Map<string, GatewayOrderResult>();
  let createCalls = 0;
  let lookupCalls = 0;

  const gateway: PaymentGatewayProvider = {
    providerName: "razorpay",
    getPublicKeyId: () => "rzp_test_synthetic",
    async createOrder(input) {
      createCalls += 1;
      if (options?.delayMs) await new Promise((r) => setTimeout(r, options.delayMs));
      if (options?.createImpl) return options.createImpl(input);
      const result: GatewayOrderResult = {
        gatewayOrderId: `order_${randomUUID().replace(/-/g, "").slice(0, 14)}`,
        amountPaise: input.amountPaise,
        currency: input.currency,
        keyId: "rzp_test_synthetic",
        receipt: input.receipt,
      };
      ordersByReceipt.set(input.receipt, result);
      return result;
    },
    async findOrderByReceipt(receipt) {
      lookupCalls += 1;
      if (options?.lookupImpl) return options.lookupImpl(receipt);
      return ordersByReceipt.get(receipt) ?? null;
    },
    verifyWebhookSignature: () => true,
    verifyCheckoutSignature: () => true,
  };

  return {
    gateway,
    ordersByReceipt,
    get createCalls() {
      return createCalls;
    },
    get lookupCalls() {
      return lookupCalls;
    },
  };
}

const describeDb = TEST_DATABASE_URL ? describe : describe.skip;

describeDb("BUG-007 end-to-end service + PostgreSQL concurrency & recovery", () => {
  it("Step 4 matrix: 2, 5, 10, and 25 concurrent service calls create exactly 1 gateway order", async () => {
    const repo = makePgBackedRepo();
    const matrix: Array<{
      concurrency: number;
      gatewayCreateCalls: number;
      gatewayLookupCalls: number;
      succeeded: number;
      pendingConflict: number;
      otherErrors: number;
      localActiveOrders: number;
    }> = [];

    for (const n of [2, 5, 10, 25]) {
      const f = makeFixture();
      const sim = makeSimulatedGateway({ delayMs: 120 });

      const outcomes = await Promise.allSettled(
        Array.from({ length: n }, () =>
          createCoursePaymentOrder(
            f.actor,
            { courseId: f.courseId, idempotencyKey: `svc-${n}-${randomUUID()}` },
            meta,
            { repo, gateway: sim.gateway, audit: async () => undefined }
          )
        )
      );

      const succeeded = outcomes.filter((o) => o.status === "fulfilled").length;
      const pendingConflict = outcomes.filter(
        (o) => o.status === "rejected" && (o.reason as { statusCode?: number }).statusCode === 409
      ).length;
      const otherErrors = outcomes.length - succeeded - pendingConflict;
      const localActiveOrders = Number(
        execSql(`SELECT count(*) FROM public.payment_orders WHERE student_id = ${sqlStr(f.studentId)}::uuid AND course_id = ${sqlStr(f.courseId)}::uuid AND status = 'created';`)
      );

      matrix.push({
        concurrency: n,
        gatewayCreateCalls: sim.createCalls,
        gatewayLookupCalls: sim.lookupCalls,
        succeeded,
        pendingConflict,
        otherErrors,
        localActiveOrders,
      });

      const succeededResults: Array<string | null> = [];
      for (const o of outcomes) {
        if (o.status === "fulfilled") succeededResults.push(o.value.gatewayOrderId);
      }
      const uniqueGatewayOrderIds = new Set(succeededResults);

      expect(sim.createCalls).toBe(1);
      expect(succeeded).toBeGreaterThanOrEqual(1);
      expect(succeeded + pendingConflict).toBe(n);
      expect(uniqueGatewayOrderIds.size).toBe(1);
      expect(otherErrors).toBe(0);
      expect(localActiveOrders).toBe(1);
    }

    console.warn("[BUG-007 SERVICE CONCURRENCY MATRIX]", JSON.stringify(matrix));
  }, 60_000);

  it("Step 4/5: timeout -> unknown -> concurrent recovery fetches existing order without duplicate createOrder", async () => {
    const f = makeFixture();
    const repo = makePgBackedRepo();
    let storedOnProvider: GatewayOrderResult | null = null;

    const sim = makeSimulatedGateway({
      createImpl: async (input) => {
        // Provider created the order, but HTTP response timed out before returning!
        storedOnProvider = {
          gatewayOrderId: `order_${randomUUID().replace(/-/g, "").slice(0, 14)}`,
          amountPaise: input.amountPaise,
          currency: input.currency,
          keyId: "rzp_test_synthetic",
          receipt: input.receipt,
        };
        throw new GatewayOrderError("timed out", false, "gateway_timeout");
      },
      lookupImpl: async (receipt) => {
        await new Promise((r) => setTimeout(r, 80));
        return storedOnProvider && storedOnProvider.receipt === receipt ? storedOnProvider : null;
      },
    });

    const first = await createCoursePaymentOrder(
      f.actor,
      { courseId: f.courseId, idempotencyKey: `to-${randomUUID()}` },
      meta,
      { repo, gateway: sim.gateway, audit: async () => undefined }
    ).catch((err) => err);
    expect((first as { statusCode?: number }).statusCode).toBe(503);
    expect(sim.createCalls).toBe(1);

    // 5 concurrent recovery attempts: exactly 1 wins lookup & finalizes, 0 extra createOrder calls!
    const recovery = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        createCoursePaymentOrder(
          f.actor,
          { courseId: f.courseId, idempotencyKey: `rec-${randomUUID()}` },
          meta,
          { repo, gateway: sim.gateway, audit: async () => undefined }
        )
      )
    );

    expect(sim.createCalls).toBe(1);
    expect(sim.lookupCalls).toBe(1);
    expect(recovery.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const fulfilled = recovery.find((r) => r.status === "fulfilled") as PromiseFulfilledResult<{ gatewayOrderId: string }>;
    expect(fulfilled.value.gatewayOrderId).toBe(storedOnProvider!.gatewayOrderId);
  });

  it("Step 5: lookup temporarily unavailable keeps order in unknown without creating a duplicate", async () => {
    const f = makeFixture();
    const repo = makePgBackedRepo();
    const sim = makeSimulatedGateway({
      createImpl: async () => {
        throw new GatewayOrderError("timed out", false, "gateway_timeout");
      },
      lookupImpl: async () => {
        throw new GatewayOrderError("lookup down", false, "gateway_lookup_failed");
      },
    });

    await expect(
      createCoursePaymentOrder(f.actor, { courseId: f.courseId, idempotencyKey: `u1-${randomUUID()}` }, meta, {
        repo,
        gateway: sim.gateway,
        audit: async () => undefined,
      })
    ).rejects.toMatchObject({ statusCode: 503 });

    await expect(
      createCoursePaymentOrder(f.actor, { courseId: f.courseId, idempotencyKey: `u2-${randomUUID()}` }, meta, {
        repo,
        gateway: sim.gateway,
        audit: async () => undefined,
      })
    ).rejects.toMatchObject({ statusCode: 503 });

    expect(sim.createCalls).toBe(1);
    expect(sim.lookupCalls).toBe(1);
    const status = execSql(`SELECT gateway_status FROM public.payment_orders WHERE student_id = ${sqlStr(f.studentId)}::uuid AND course_id = ${sqlStr(f.courseId)}::uuid;`);
    expect(status).toBe("unknown");
  });

  it("Step 5: recovery with amount mismatch preserves unknown state for manual reconciliation", async () => {
    const f = makeFixture(199900);
    const repo = makePgBackedRepo();
    const sim = makeSimulatedGateway({
      createImpl: async () => {
        throw new GatewayOrderError("timed out", false, "gateway_timeout");
      },
      lookupImpl: async (receipt) => ({
        gatewayOrderId: `order_${randomUUID().replace(/-/g, "").slice(0, 14)}`,
        amountPaise: 99900, // mismatched!
        currency: "INR",
        keyId: "rzp_test_synthetic",
        receipt,
      }),
    });

    await expect(
      createCoursePaymentOrder(f.actor, { courseId: f.courseId, idempotencyKey: `m1-${randomUUID()}` }, meta, {
        repo,
        gateway: sim.gateway,
        audit: async () => undefined,
      })
    ).rejects.toMatchObject({ statusCode: 503 });

    await expect(
      createCoursePaymentOrder(f.actor, { courseId: f.courseId, idempotencyKey: `m2-${randomUUID()}` }, meta, {
        repo,
        gateway: sim.gateway,
        audit: async () => undefined,
      })
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(sim.createCalls).toBe(1);
    const row = execSql(`SELECT gateway_status || '|' || coalesce(last_error_code, '') FROM public.payment_orders WHERE student_id = ${sqlStr(f.studentId)}::uuid AND course_id = ${sqlStr(f.courseId)}::uuid;`);
    expect(row).toBe("unknown|recovery_mismatch");
  });
});
