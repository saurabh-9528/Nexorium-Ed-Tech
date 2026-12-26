import { describe, expect, it } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const TEST_DATABASE_URL = process.env.NEXORIUM_TEST_DATABASE_URL?.trim();
const PSQL_PATH = process.env.NEXORIUM_PSQL_PATH?.trim() || "psql";
const PSQL_ARGS = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"];

interface ReserveResult {
  outcome: string;
  enrollment_status?: string;
  order?: {
    id: string;
    student_id: string;
    course_id: string;
    amount_paise: number;
    currency: string;
    idempotency_key: string;
    gateway_order_id: string | null;
    receipt: string | null;
    gateway_status: string | null;
    reservation_expires_at: string | null;
    last_error_code: string | null;
    status: string;
  };
}

interface FinalizeResult {
  outcome: string;
  order?: ReserveResult["order"];
}

interface ClaimResult {
  claimed: boolean;
  order?: ReserveResult["order"];
}

function sqlString(value: string | null | undefined): string {
  if (value === null || value === undefined) return "NULL";
  return `'${value.replace(/'/g, "''")}'`;
}

function runPsql(sql: string) {
  return spawnSync(PSQL_PATH, [...PSQL_ARGS, TEST_DATABASE_URL!], {
    input: sql,
    encoding: "utf8",
  });
}

function execSql(sql: string): string {
  const res = runPsql(sql);
  if (res.status !== 0) {
    throw new Error(`psql failed (${res.status}): ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

function runPsqlAsync(sql: string): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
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
    child.on("close", (status) => resolve({ status, stdout: stdout.trim(), stderr: stderr.trim() }));
    child.stdin.write(sql);
    child.stdin.end();
  });
}

function createFixture(pricePaise = 199900) {
  const studentId = randomUUID();
  const instructorId = randomUUID();
  const courseId = randomUUID();
  const emailStudent = `student_${studentId.slice(0, 8)}@test.nexorium.in`;
  const emailInst = `inst_${instructorId.slice(0, 8)}@test.nexorium.in`;
  execSql(`
    INSERT INTO auth.users (id, email) VALUES
      (${sqlString(studentId)}, ${sqlString(emailStudent)}),
      (${sqlString(instructorId)}, ${sqlString(emailInst)});
    INSERT INTO public.profiles (id, email, full_name) VALUES
      (${sqlString(studentId)}, ${sqlString(emailStudent)}, 'Test Student'),
      (${sqlString(instructorId)}, ${sqlString(emailInst)}, 'Test Instructor')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.courses (id, title, slug, description, instructor_id, price_paise, status, requires_verified_student)
    VALUES (${sqlString(courseId)}, 'BUG-007 Course', ${sqlString("bug007-" + courseId.slice(0, 8))}, 'Test course', ${sqlString(instructorId)}, ${pricePaise}, 'published', false);
  `);
  return { studentId, instructorId, courseId, pricePaise };
}

function reserveCall(params: {
  studentId: string;
  courseId: string;
  amountPaise: number;
  currency?: string;
  idempotencyKey: string;
  leaseSeconds?: number;
  maxOrderAgeSeconds?: number;
}): ReserveResult {
  const out = execSql(`
    SELECT public.reserve_payment_order(
      ${sqlString(params.studentId)}::uuid,
      ${sqlString(params.courseId)}::uuid,
      ${params.amountPaise},
      ${sqlString(params.currency ?? "INR")},
      ${sqlString(params.idempotencyKey)},
      ${params.leaseSeconds ?? 60},
      ${params.maxOrderAgeSeconds ?? 86400}
    )::text;
  `);
  return JSON.parse(out) as ReserveResult;
}

function reserveSql(params: {
  studentId: string;
  courseId: string;
  amountPaise: number;
  currency?: string;
  idempotencyKey: string;
}): string {
  return `
    SELECT public.reserve_payment_order(
      ${sqlString(params.studentId)}::uuid,
      ${sqlString(params.courseId)}::uuid,
      ${params.amountPaise},
      ${sqlString(params.currency ?? "INR")},
      ${sqlString(params.idempotencyKey)},
      60,
      86400
    )::text;
  `;
}

function finalizeCall(params: {
  orderId: string;
  gatewayOrderId: string;
  amountPaise: number;
  currency?: string;
}): FinalizeResult {
  const out = execSql(`
    SELECT public.finalize_payment_order_reservation(
      ${sqlString(params.orderId)}::uuid,
      ${sqlString(params.gatewayOrderId)},
      ${params.amountPaise},
      ${sqlString(params.currency ?? "INR")}
    )::text;
  `);
  return JSON.parse(out) as FinalizeResult;
}

function failCall(orderId: string, outcome: "failed_definite" | "unknown", code: string) {
  execSql(`
    SELECT public.fail_payment_order_reservation(
      ${sqlString(orderId)}::uuid,
      ${sqlString(outcome)},
      ${sqlString(code)}
    );
  `);
}

function claimRecoveryCall(orderId: string, leaseSeconds = 60): ClaimResult {
  const out = execSql(`
    SELECT public.claim_payment_order_recovery(
      ${sqlString(orderId)}::uuid,
      ${leaseSeconds}
    )::text;
  `);
  return JSON.parse(out) as ClaimResult;
}

function countOrders(studentId: string, courseId: string, status?: string): number {
  const filter = status ? `AND status = ${sqlString(status)}` : "";
  return Number(
    execSql(`
      SELECT count(*) FROM public.payment_orders
      WHERE student_id = ${sqlString(studentId)}::uuid
        AND course_id = ${sqlString(courseId)}::uuid
        ${filter};
    `)
  );
}

const describeDb = TEST_DATABASE_URL ? describe : describe.skip;

describeDb("BUG-007 DB-backed order coordination & concurrency (PostgreSQL)", () => {
  it("TC-001/TC-002: normal reservation, finalize, and repeated identical request reuse", () => {
    const f = createFixture();
    const idem = `idem-${randomUUID()}`;

    const r1 = reserveCall({ studentId: f.studentId, courseId: f.courseId, amountPaise: f.pricePaise, idempotencyKey: idem });
    expect(r1.outcome).toBe("reserved");
    expect(r1.order?.gateway_status).toBe("reserving");
    expect(r1.order?.receipt).toMatch(/^nx_[a-f0-9]{32}$/);
    expect(r1.order!.receipt!.length).toBeLessThanOrEqual(40);

    const fin = finalizeCall({
      orderId: r1.order!.id,
      gatewayOrderId: `order_${randomUUID().replace(/-/g, "").slice(0, 14)}`,
      amountPaise: f.pricePaise,
    });
    expect(fin.outcome).toBe("finalized");
    expect(fin.order?.gateway_status).toBe("ready");

    const r2 = reserveCall({ studentId: f.studentId, courseId: f.courseId, amountPaise: f.pricePaise, idempotencyKey: idem });
    expect(r2.outcome).toBe("reuse_existing");
    expect(r2.order?.id).toBe(r1.order?.id);
    expect(countOrders(f.studentId, f.courseId)).toBe(1);
  });

  it("TC-003/TC-004/TC-027: concurrent identical and different idempotency keys serialize across DB sessions", async () => {
    const f = createFixture();
    const sharedKey = `shared-${randomUUID()}`;

    // 5 concurrent sessions with the exact same idempotency key
    const sameResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        runPsqlAsync(
          reserveSql({ studentId: f.studentId, courseId: f.courseId, amountPaise: f.pricePaise, idempotencyKey: sharedKey })
        )
      )
    );
    const sameParsed = sameResults.map((r) => JSON.parse(r.stdout) as ReserveResult);
    expect(sameParsed.filter((r) => r.outcome === "reserved")).toHaveLength(1);
    expect(sameParsed.filter((r) => r.outcome === "reservation_in_progress")).toHaveLength(4);
    expect(countOrders(f.studentId, f.courseId, "created")).toBe(1);

    // 5 concurrent sessions with DIFFERENT idempotency keys for same (student, course)
    const diffResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        runPsqlAsync(
          reserveSql({ studentId: f.studentId, courseId: f.courseId, amountPaise: f.pricePaise, idempotencyKey: `diff-${randomUUID()}` })
        )
      )
    );
    const diffParsed = diffResults.map((r) => JSON.parse(r.stdout) as ReserveResult);
    expect(diffParsed.filter((r) => r.outcome === "reserved")).toHaveLength(0);
    expect(diffParsed.filter((r) => r.outcome === "reservation_in_progress")).toHaveLength(5);
    expect(countOrders(f.studentId, f.courseId, "created")).toBe(1);
  });

  it("TC-006/TC-010: eligible order reuse across keys and conflicting key reuse rejected", () => {
    const f = createFixture();
    const other = createFixture();
    const idem = `idem-${randomUUID()}`;

    const r1 = reserveCall({ studentId: f.studentId, courseId: f.courseId, amountPaise: f.pricePaise, idempotencyKey: idem });
    const gwId = `order_${randomUUID().replace(/-/g, "").slice(0, 14)}`;
    finalizeCall({ orderId: r1.order!.id, gatewayOrderId: gwId, amountPaise: f.pricePaise });

    // Different key, same student + course reuses open ready order
    const reuse = reserveCall({ studentId: f.studentId, courseId: f.courseId, amountPaise: f.pricePaise, idempotencyKey: `other-${randomUUID()}` });
    expect(reuse.outcome).toBe("reuse_existing");
    expect(reuse.order?.gateway_order_id).toBe(gwId);

    // Same key, different student => idempotency_conflict
    const conflictStudent = reserveCall({ studentId: other.studentId, courseId: f.courseId, amountPaise: f.pricePaise, idempotencyKey: idem });
    expect(conflictStudent.outcome).toBe("idempotency_conflict");

    // Same key, different course => idempotency_conflict
    const conflictCourse = reserveCall({ studentId: f.studentId, courseId: other.courseId, amountPaise: f.pricePaise, idempotencyKey: idem });
    expect(conflictCourse.outcome).toBe("idempotency_conflict");
  });

  it("TC-007/TC-019/TC-020: expired order and price/currency change expire old row and reserve fresh", () => {
    const f = createFixture(199900);
    const r1 = reserveCall({ studentId: f.studentId, courseId: f.courseId, amountPaise: 199900, idempotencyKey: `p1-${randomUUID()}` });
    finalizeCall({ orderId: r1.order!.id, gatewayOrderId: `order_${randomUUID().replace(/-/g, "").slice(0, 14)}`, amountPaise: 199900 });

    // Price change expires old unpaid order and reserves new amount
    const r2 = reserveCall({ studentId: f.studentId, courseId: f.courseId, amountPaise: 249900, idempotencyKey: `p2-${randomUUID()}` });
    expect(r2.outcome).toBe("reserved");
    expect(r2.order?.amount_paise).toBe(249900);
    expect(countOrders(f.studentId, f.courseId, "expired")).toBe(1);
    expect(countOrders(f.studentId, f.courseId, "created")).toBe(1);

    // Currency mismatch on finalize moves order to unknown (not ready)
    const finMismatch = finalizeCall({
      orderId: r2.order!.id,
      gatewayOrderId: `order_${randomUUID().replace(/-/g, "").slice(0, 14)}`,
      amountPaise: 249900,
      currency: "USD",
    });
    expect(finMismatch.outcome).toBe("currency_mismatch");
    expect(finMismatch.order?.gateway_status).toBe("unknown");
    expect(finMismatch.order?.last_error_code).toBe("currency_mismatch");
  });

  it("TC-009/TC-028: existing active/completed enrollment blocks new reservations", () => {
    const f = createFixture();
    execSql(`
      INSERT INTO public.enrollments (student_id, course_id, status, progress_percent, completed_at)
      VALUES (${sqlString(f.studentId)}::uuid, ${sqlString(f.courseId)}::uuid, 'completed', 100, now());
    `);
    const r = reserveCall({ studentId: f.studentId, courseId: f.courseId, amountPaise: f.pricePaise, idempotencyKey: `enr-${randomUUID()}` });
    expect(r.outcome).toBe("already_enrolled");
    expect(r.enrollment_status).toBe("completed");
    expect(countOrders(f.studentId, f.courseId)).toBe(0);
  });

  it("TC-011/TC-012: different students and different courses remain independent", () => {
    const f1 = createFixture();
    const f2 = createFixture();

    const a = reserveCall({ studentId: f1.studentId, courseId: f1.courseId, amountPaise: f1.pricePaise, idempotencyKey: `s1c1-${randomUUID()}` });
    const b = reserveCall({ studentId: f2.studentId, courseId: f1.courseId, amountPaise: f1.pricePaise, idempotencyKey: `s2c1-${randomUUID()}` });
    const c = reserveCall({ studentId: f1.studentId, courseId: f2.courseId, amountPaise: f2.pricePaise, idempotencyKey: `s1c2-${randomUUID()}` });

    expect(a.outcome).toBe("reserved");
    expect(b.outcome).toBe("reserved");
    expect(c.outcome).toBe("reserved");
  });

  it("TC-013/TC-014/TC-017/TC-018: definite failure, unknown outcome, stale lease, and atomic recovery claim", async () => {
    const f = createFixture();
    const k1 = `fail-${randomUUID()}`;
    const r1 = reserveCall({ studentId: f.studentId, courseId: f.courseId, amountPaise: f.pricePaise, idempotencyKey: k1 });
    failCall(r1.order!.id, "failed_definite", "gateway_http_400");
    expect(countOrders(f.studentId, f.courseId, "failed")).toBe(1);

    // Retry with new key reserves cleanly after definite failure
    const r2 = reserveCall({ studentId: f.studentId, courseId: f.courseId, amountPaise: f.pricePaise, idempotencyKey: `retry-${randomUUID()}` });
    expect(r2.outcome).toBe("reserved");

    // Simulate timeout / stale lease
    execSql(`
      UPDATE public.payment_orders
      SET reservation_expires_at = now() - interval '5 seconds'
      WHERE id = ${sqlString(r2.order!.id)}::uuid;
    `);
    const stale = reserveCall({ studentId: f.studentId, courseId: f.courseId, amountPaise: f.pricePaise, idempotencyKey: `stale-${randomUUID()}` });
    expect(stale.outcome).toBe("recovery_required");
    expect(stale.order?.gateway_status).toBe("unknown");

    // Concurrent recovery claims: exactly one wins
    const claims = await Promise.all(
      Array.from({ length: 5 }, () =>
        runPsqlAsync(`SELECT public.claim_payment_order_recovery(${sqlString(r2.order!.id)}::uuid, 60)::text;`)
      )
    );
    const parsedClaims = claims.map((c) => JSON.parse(c.stdout) as ClaimResult);
    expect(parsedClaims.filter((c) => c.claimed)).toHaveLength(1);
    expect(parsedClaims.filter((c) => !c.claimed)).toHaveLength(4);
    expect(claimRecoveryCall(r2.order!.id).claimed).toBe(false);
  });

  it("TC-024: partial unique index rejects duplicate active created orders directly at DB level", () => {
    const f = createFixture();
    reserveCall({ studentId: f.studentId, courseId: f.courseId, amountPaise: f.pricePaise, idempotencyKey: `idx1-${randomUUID()}` });

    const rawInsert = runPsql(`
      INSERT INTO public.payment_orders (student_id, course_id, amount_paise, currency, idempotency_key, status)
      VALUES (${sqlString(f.studentId)}::uuid, ${sqlString(f.courseId)}::uuid, ${f.pricePaise}, 'INR', ${sqlString("idx2-" + randomUUID())}, 'created');
    `);
    expect(rawInsert.status).not.toBe(0);
    expect(rawInsert.stderr).toMatch(/duplicate key|unique/i);
  });

  it("Step 9 concurrency matrix: 2, 5, 10, and 25 concurrent requests with distinct idempotency keys", async () => {
    const matrix: Array<{
      concurrency: number;
      reserved: number;
      inProgress: number;
      other: number;
      localCreatedOrders: number;
      failedQueries: number;
    }> = [];

    for (const n of [2, 5, 10, 25]) {
      const f = createFixture();
      const responses = await Promise.all(
        Array.from({ length: n }, () =>
          runPsqlAsync(
            reserveSql({
              studentId: f.studentId,
              courseId: f.courseId,
              amountPaise: f.pricePaise,
              idempotencyKey: `mx-${n}-${randomUUID()}`,
            })
          )
        )
      );
      const failedQueries = responses.filter((r) => r.status !== 0).length;
      const parsed = responses.filter((r) => r.status === 0).map((r) => JSON.parse(r.stdout) as ReserveResult);
      const reserved = parsed.filter((r) => r.outcome === "reserved").length;
      const inProgress = parsed.filter((r) => r.outcome === "reservation_in_progress").length;
      const other = parsed.length - reserved - inProgress;
      const localCreatedOrders = countOrders(f.studentId, f.courseId, "created");

      matrix.push({ concurrency: n, reserved, inProgress, other, localCreatedOrders, failedQueries });

      expect(failedQueries).toBe(0);
      expect(reserved).toBe(1);
      expect(inProgress).toBe(n - 1);
      expect(other).toBe(0);
      expect(localCreatedOrders).toBe(1);
    }

    console.warn("[BUG-007 CONCURRENCY MATRIX]", JSON.stringify(matrix));
  }, 60_000);
});
