import { describe, expect, it } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

const TEST_DATABASE_URL = process.env.NEXORIUM_TEST_DATABASE_URL?.trim();
const PSQL_PATH = process.env.NEXORIUM_PSQL_PATH?.trim() || "psql";
const PSQL_ARGS = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"];
const AUDIT_SCRIPT_PATH = path.resolve(
  process.cwd(),
  "tests/db/bug017-reconciliation-audit.sql"
);

interface PsqlResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

interface PaymentRpcResult {
  outcome: string;
  reason?: string;
  order_id?: string;
  student_id?: string;
  course_id?: string;
  order_status?: string;
  transaction_id?: string;
  existing_transaction_id?: string | null;
  enrollment_id?: string;
  enrollment_status?: string;
  amount_paise?: number;
  currency?: string;
  amount_matches_order?: boolean;
  currency_matches_order?: boolean;
  already_processed?: boolean;
}

interface TransactionRow {
  status: string;
  paymentId: string | null;
  amount: number;
  eventId: string | null;
}

interface TransactionDetail extends TransactionRow {
  id: string;
  rawSummary: Record<string, unknown>;
}

interface EnrollmentRow {
  id: string;
  status: string;
  progress: number;
  completedAt: string | null;
}

interface LessonProgressRow {
  lessonId: string;
  isCompleted: boolean;
  completedAt: string | null;
}

interface AuditFinding {
  check_code: string;
  severity: string;
  order_id: string | null;
  transaction_id: string | null;
  student_id: string | null;
  course_id: string | null;
  details: Record<string, unknown>;
}

interface SettlementState {
  orderStatus: string;
  transactions: TransactionRow[];
  enrollments: EnrollmentRow[];
}

interface Fixture {
  studentId: string;
  instructorId: string;
  courseId: string;
  orderId: string;
  gatewayOrderId: string;
}

function quoteSql(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function getDatabaseUrl(): string {
  if (!TEST_DATABASE_URL) {
    throw new Error("NEXORIUM_TEST_DATABASE_URL is not configured.");
  }
  // Safety guard: this suite creates failure-injection triggers on core payment
  // and enrollment tables. It must only ever run against a dedicated test DB.
  let databaseName = "";
  try {
    databaseName = decodeURIComponent(new URL(TEST_DATABASE_URL).pathname.replace(/^\//, ""));
  } catch {
    throw new Error("NEXORIUM_TEST_DATABASE_URL is not a valid PostgreSQL URL.");
  }
  if (!/test/i.test(databaseName)) {
    throw new Error(
      `Refusing to run destructive payment DB tests against non-test database "${databaseName || "(default)"}". ` +
        "Use a dedicated disposable test database whose name contains 'test'."
    );
  }
  return TEST_DATABASE_URL;
}

function runPsql(sql: string, options: { role?: string } = {}): PsqlResult {
  const prefix = options.role ? `SET ROLE ${options.role}; ` : "";
  const result = spawnSync(PSQL_PATH, [...PSQL_ARGS, getDatabaseUrl()], {
    input: `${prefix}${sql}`,
    encoding: "utf8",
    timeout: 15000,
  });
  if (result.error) {
    throw result.error;
  }
  return {
    status: result.status,
    stdout: (result.stdout ?? "").trim(),
    stderr: (result.stderr ?? "").trim(),
  };
}

function sqlOk(sql: string, options: { role?: string } = {}): string {
  const result = runPsql(sql, options);
  if (result.status !== 0) {
    throw new Error(`SQL failed (${result.status}): ${result.stderr}`);
  }
  return result.stdout;
}

function callProcessWebhook(options: {
  gatewayOrderId: string;
  webhookEventId: string;
  eventType?: "payment.captured" | "payment.failed";
  gatewayPaymentId?: string | null;
  amountPaise?: number;
  currency?: string;
  role?: string;
}): PsqlResult {
  const eventType = options.eventType ?? "payment.captured";
  const paymentIdSql =
    options.gatewayPaymentId === undefined || options.gatewayPaymentId === null
      ? "NULL"
      : quoteSql(options.gatewayPaymentId);
  const sql = `SELECT public.process_razorpay_payment_webhook(
    ${quoteSql(eventType)},
    ${quoteSql(options.gatewayOrderId)},
    ${paymentIdSql},
    ${quoteSql(options.webhookEventId)},
    ${options.amountPaise ?? 199900},
    ${quoteSql(options.currency ?? "INR")},
    '{}'::jsonb
  );`;
  return runPsql(sql, { role: options.role });
}

function processWebhookJson(options: {
  gatewayOrderId: string;
  webhookEventId: string;
  eventType?: "payment.captured" | "payment.failed";
  gatewayPaymentId?: string | null;
  amountPaise?: number;
  currency?: string;
  role?: string;
}): PaymentRpcResult {
  const result = callProcessWebhook(options);
  if (result.status !== 0) {
    throw new Error(`RPC failed (${result.status}): ${result.stderr}`);
  }
  return JSON.parse(result.stdout) as PaymentRpcResult;
}

function createFixture(
  options: {
    orderStatus?: string;
    amountPaise?: number;
    currency?: string;
  } = {}
): Fixture {
  const studentId = randomUUID();
  const instructorId = randomUUID();
  const courseId = randomUUID();
  const orderId = randomUUID();
  const gatewayOrderId = `rzp_order_${randomUUID()}`;
  const amountPaise = options.amountPaise ?? 199900;
  const currency = options.currency ?? "INR";
  const orderStatus = options.orderStatus ?? "created";

  sqlOk(`
    INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at)
    VALUES
      (
        ${quoteSql(studentId)},
        ${quoteSql(`student-${studentId}@test.nexorium.local`)},
        jsonb_build_object('full_name', 'Test Student'),
        now()
      ),
      (
        ${quoteSql(instructorId)},
        ${quoteSql(`instructor-${instructorId}@test.nexorium.local`)},
        jsonb_build_object('full_name', 'Test Instructor'),
        now()
      );

    INSERT INTO public.courses (
      id, title, slug, description, level, price_paise,
      requires_verified_student, status, instructor_id
    )
    VALUES (
      ${quoteSql(courseId)},
      'BUG-017 Test Course',
      ${quoteSql(`course-${courseId}`)},
      'Test course for atomic payment settlement verification.',
      'beginner',
      ${amountPaise},
      false,
      'published',
      ${quoteSql(instructorId)}
    );

    INSERT INTO public.payment_orders (
      id, student_id, course_id, amount_paise, currency,
      idempotency_key, gateway_order_id, status
    )
    VALUES (
      ${quoteSql(orderId)},
      ${quoteSql(studentId)},
      ${quoteSql(courseId)},
      ${amountPaise},
      ${quoteSql(currency)},
      ${quoteSql(`idem-${orderId}`)},
      ${quoteSql(gatewayOrderId)},
      ${quoteSql(orderStatus)}
    );
  `);

  return { studentId, instructorId, courseId, orderId, gatewayOrderId };
}

function readState(fixture: Fixture): SettlementState {
  const sql = `SELECT json_build_object(
    'orderStatus', (
      SELECT o.status FROM public.payment_orders o
      WHERE o.id = ${quoteSql(fixture.orderId)}
    ),
    'transactions', COALESCE((
      SELECT json_agg(json_build_object(
        'status', t.status,
        'paymentId', t.gateway_payment_id,
        'amount', t.amount_paise,
        'eventId', t.webhook_event_id
      ) ORDER BY t.created_at)
      FROM public.payment_transactions t
      WHERE t.order_id = ${quoteSql(fixture.orderId)}
    ), '[]'::json),
    'enrollments', COALESCE((
      SELECT json_agg(json_build_object(
        'id', e.id,
        'status', e.status,
        'progress', e.progress_percent,
        'completedAt', e.completed_at
      ) ORDER BY e.enrolled_at)
      FROM public.enrollments e
      WHERE e.student_id = ${quoteSql(fixture.studentId)}
        AND e.course_id = ${quoteSql(fixture.courseId)}
    ), '[]'::json)
  );`;
  return JSON.parse(sqlOk(sql)) as SettlementState;
}

function readTransactionDetails(fixture: Fixture): TransactionDetail[] {
  const sql = `SELECT COALESCE((
    SELECT json_agg(json_build_object(
      'id', t.id,
      'status', t.status,
      'paymentId', t.gateway_payment_id,
      'amount', t.amount_paise,
      'eventId', t.webhook_event_id,
      'rawSummary', t.raw_event_summary
    ) ORDER BY t.created_at, t.id)
    FROM public.payment_transactions t
    WHERE t.order_id = ${quoteSql(fixture.orderId)}
  ), '[]'::json);`;
  return JSON.parse(sqlOk(sql)) as TransactionDetail[];
}

function readLessonProgress(enrollmentId: string): LessonProgressRow[] {
  const sql = `SELECT COALESCE((
    SELECT json_agg(json_build_object(
      'lessonId', lp.lesson_id,
      'isCompleted', lp.is_completed,
      'completedAt', lp.completed_at
    ) ORDER BY lp.lesson_id)
    FROM public.lesson_progress lp
    WHERE lp.enrollment_id = ${quoteSql(enrollmentId)}
  ), '[]'::json);`;
  return JSON.parse(sqlOk(sql)) as LessonProgressRow[];
}

function runAuditScript(): AuditFinding[] {
  const result = spawnSync(
    PSQL_PATH,
    [...PSQL_ARGS, "-f", AUDIT_SCRIPT_PATH, getDatabaseUrl()],
    { encoding: "utf8", timeout: 15000 }
  );
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Audit script failed (${result.status}): ${result.stderr}`);
  }
  const output = (result.stdout ?? "").trim();
  return JSON.parse(output) as AuditFinding[];
}

function runAuditScriptReadOnly(): AuditFinding[] {
  const script = readFileSync(AUDIT_SCRIPT_PATH, "utf8");
  const result = spawnSync(PSQL_PATH, [...PSQL_ARGS, getDatabaseUrl()], {
    input: `SET default_transaction_read_only = on;\n${script}`,
    encoding: "utf8",
    timeout: 15000,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `Read-only audit script failed (${result.status}): ${result.stderr}`
    );
  }
  return JSON.parse((result.stdout ?? "").trim()) as AuditFinding[];
}

function seedTransaction(
  fixture: Fixture,
  options: {
    id?: string;
    status?: string;
    amountPaise?: number;
    paymentId?: string | null;
    eventId?: string | null;
    rawSummary?: Record<string, unknown>;
  } = {}
): string {
  const id = options.id ?? randomUUID();
  const status = options.status ?? "captured";
  const amountPaise = options.amountPaise ?? 199900;
  const paymentId =
    options.paymentId === undefined ? `pay_${randomUUID()}` : options.paymentId;
  const eventId =
    options.eventId === undefined ? `evt_${randomUUID()}` : options.eventId;
  const rawSummary = options.rawSummary ?? {};

  sqlOk(`
    INSERT INTO public.payment_transactions (
      id, order_id, gateway_payment_id, webhook_event_id, amount_paise,
      status, signature_verified, raw_event_summary
    )
    VALUES (
      ${quoteSql(id)},
      ${quoteSql(fixture.orderId)},
      ${paymentId === null ? "NULL" : quoteSql(paymentId)},
      ${eventId === null ? "NULL" : quoteSql(eventId)},
      ${amountPaise},
      ${quoteSql(status)},
      true,
      ${quoteSql(JSON.stringify(rawSummary))}::jsonb
    );
  `);
  return id;
}

function seedEnrollment(
  fixture: Fixture,
  options: {
    id?: string;
    status?: string;
    progressPercent?: number;
    completedAt?: string | null;
  } = {}
): string {
  const id = options.id ?? randomUUID();
  const status = options.status ?? "active";
  const progressPercent = options.progressPercent ?? 0;
  const completedAt = options.completedAt ?? null;

  sqlOk(`
    INSERT INTO public.enrollments (
      id, student_id, course_id, status, progress_percent, completed_at
    )
    VALUES (
      ${quoteSql(id)},
      ${quoteSql(fixture.studentId)},
      ${quoteSql(fixture.courseId)},
      ${quoteSql(status)},
      ${progressPercent},
      ${completedAt ? `${quoteSql(completedAt)}::timestamptz` : "NULL"}
    );
  `);
  return id;
}

function seedLesson(courseId: string): string {
  const moduleId = randomUUID();
  const lessonId = randomUUID();
  sqlOk(`
    INSERT INTO public.course_modules (id, course_id, title, sort_order)
    VALUES (${quoteSql(moduleId)}, ${quoteSql(courseId)}, 'Test Module', 1);

    INSERT INTO public.lessons (
      id, module_id, title, content_type, sort_order
    )
    VALUES (
      ${quoteSql(lessonId)}, ${quoteSql(moduleId)}, 'Test Lesson', 'article', 1
    );
  `);
  return lessonId;
}

function captureSummary(
  fixture: Fixture,
  paymentId: string,
  overrides: {
    gatewayOrderId?: string;
    currency?: string;
    amountPaise?: number;
  } = {}
): Record<string, unknown> {
  return {
    eventType: "payment.captured",
    gatewayOrderId: overrides.gatewayOrderId ?? fixture.gatewayOrderId,
    gatewayPaymentId: paymentId,
    currency: overrides.currency ?? "INR",
    amountPaise: overrides.amountPaise ?? 199900,
  };
}

function tableRowCounts(): Record<string, number> {
  return JSON.parse(
    sqlOk(`SELECT json_build_object(
      'orders', (SELECT count(*)::int FROM public.payment_orders),
      'transactions', (SELECT count(*)::int FROM public.payment_transactions),
      'enrollments', (SELECT count(*)::int FROM public.enrollments),
      'lessonProgress', (SELECT count(*)::int FROM public.lesson_progress)
    );`)
  ) as Record<string, number>;
}

function findingsForFixture(
  findings: AuditFinding[],
  fixture: Fixture,
  transactionIds: string[] = []
): AuditFinding[] {
  return findings.filter(
    (f) =>
      f.order_id === fixture.orderId ||
      f.student_id === fixture.studentId ||
      f.course_id === fixture.courseId ||
      (f.transaction_id !== null && transactionIds.includes(f.transaction_id))
  );
}

function checkCodesForFixture(
  findings: AuditFinding[],
  fixture: Fixture,
  transactionIds: string[] = []
): string[] {
  return [
    ...new Set(
      findingsForFixture(findings, fixture, transactionIds).map(
        (f) => f.check_code
      )
    ),
  ].sort();
}

function installFailureTrigger(
  target: "payment_transactions" | "payment_orders" | "enrollments",
  event: "INSERT" | "UPDATE"
): string {
  const triggerName = `zz_test_fail_${target}_${event.toLowerCase()}`;
  const functionName = `${triggerName}_fn`;
  sqlOk(`
    CREATE OR REPLACE FUNCTION public.${functionName}()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
    BEGIN
      RAISE EXCEPTION 'forced test failure on ${target}';
    END;
    $$;

    DROP TRIGGER IF EXISTS ${triggerName} ON public.${target};
    CREATE TRIGGER ${triggerName}
      BEFORE ${event} ON public.${target}
      FOR EACH ROW EXECUTE FUNCTION public.${functionName}();
  `);
  return triggerName;
}

function dropFailureTrigger(
  target: "payment_transactions" | "payment_orders" | "enrollments",
  triggerName: string
): void {
  sqlOk(`
    DROP TRIGGER IF EXISTS ${triggerName} ON public.${target};
    DROP FUNCTION IF EXISTS public.${triggerName}_fn();
  `);
}

function spawnPsqlAsync(sql: string): Promise<PsqlResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(PSQL_PATH, [...PSQL_ARGS, getDatabaseUrl()]);
    let stdout = "";
    let stderr = "";

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ status: code, stdout: stdout.trim(), stderr: stderr.trim() });
    });

    child.stdin?.write(sql);
    child.stdin?.end();
  });
}

function extractMarkedResult(output: string, marker: string): PaymentRpcResult {
  const line = output
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.startsWith(`${marker}:`));
  if (!line) {
    throw new Error(`Missing ${marker} result in output: ${output}`);
  }
  return JSON.parse(line.slice(marker.length + 1)) as PaymentRpcResult;
}

async function waitForSleepingSession(sleepSeconds: number): Promise<void> {
  const pattern = `%pg_sleep(${sleepSeconds.toFixed(1)})%`;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const count = Number(
      sqlOk(
        `SELECT count(*) FROM pg_stat_activity
         WHERE state = 'active'
           AND query ILIKE ${quoteSql(pattern)}
           AND pid <> pg_backend_pid();`
      )
    );
    if (count > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("Timed out waiting for the concurrent transaction to hold its lock.");
}

describe.skipIf(!TEST_DATABASE_URL)(
  "payments DB-backed atomic settlement (requires dedicated PostgreSQL test database)",
  () => {
    it("TC-001/TC-002: atomically records transaction, marks order paid, and activates enrollment", () => {
      const fixture = createFixture();
      const paymentId = `pay_${randomUUID()}`;
      const eventId = `evt_${randomUUID()}`;

      const result = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: eventId,
        gatewayPaymentId: paymentId,
        amountPaise: 199900,
        currency: "INR",
      });

      expect(result).toMatchObject({
        outcome: "settled",
        order_id: fixture.orderId,
        student_id: fixture.studentId,
        course_id: fixture.courseId,
        order_status: "paid",
        already_processed: false,
        enrollment_status: "active",
      });
      expect(result.transaction_id).toBeTruthy();
      expect(result.enrollment_id).toBeTruthy();

      const state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toEqual([
        { status: "captured", paymentId, amount: 199900, eventId },
      ]);
      expect(state.enrollments).toHaveLength(1);
      expect(state.enrollments[0]).toMatchObject({
        id: result.enrollment_id,
        status: "active",
        progress: 0,
      });
    });

    it("TC-003/TC-004/TC-014: duplicate webhook and duplicate payment deliveries are idempotent and cause no duplicate writes", () => {
      const fixture = createFixture();
      const paymentId = `pay_${randomUUID()}`;
      const eventId = `evt_${randomUUID()}`;

      const first = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: eventId,
        gatewayPaymentId: paymentId,
      });
      expect(first.outcome).toBe("settled");

      const duplicateEvent = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: eventId,
        gatewayPaymentId: paymentId,
      });
      expect(duplicateEvent.outcome).toBe("already_processed");
      expect(duplicateEvent.already_processed).toBe(true);
      expect(duplicateEvent.transaction_id).toBe(first.transaction_id);

      const duplicatePaymentDifferentEvent = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: paymentId,
      });
      expect(duplicatePaymentDifferentEvent.outcome).toBe("already_processed");
      expect(duplicatePaymentDifferentEvent.already_processed).toBe(true);
      expect(duplicatePaymentDifferentEvent.transaction_id).toBe(
        first.transaction_id
      );

      const state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(1);
      expect(state.enrollments).toHaveLength(1);
    });

    it(
      "TC-005: concurrent duplicate settlement calls serialize on the order row and only one settles",
      async () => {
        const fixture = createFixture();
        const paymentA = `pay_${randomUUID()}`;
        const eventA = `evt_${randomUUID()}`;
        const sleepSeconds = 2.0;

        const sessionA = spawnPsqlAsync(`
          BEGIN;
          SELECT 'A_RESULT:' || public.process_razorpay_payment_webhook(
            'payment.captured',
            ${quoteSql(fixture.gatewayOrderId)},
            ${quoteSql(paymentA)},
            ${quoteSql(eventA)},
            199900,
            'INR',
            '{}'::jsonb
          )::text;
          SELECT pg_sleep(${sleepSeconds.toFixed(1)});
          COMMIT;
        `);

        try {
          await waitForSleepingSession(sleepSeconds);

          const startedB = Date.now();
          const resultB = await spawnPsqlAsync(`
            SELECT 'B_RESULT:' || public.process_razorpay_payment_webhook(
              'payment.captured',
              ${quoteSql(fixture.gatewayOrderId)},
              ${quoteSql(paymentA)},
              ${quoteSql(eventA)},
              199900,
              'INR',
              '{}'::jsonb
            )::text;
          `);
          const elapsedB = Date.now() - startedB;

          const resultA = await sessionA;
          expect(resultA.status).toBe(0);
          expect(resultB.status).toBe(0);

          const parsedA = extractMarkedResult(resultA.stdout, "A_RESULT");
          const parsedB = extractMarkedResult(resultB.stdout, "B_RESULT");

          expect(parsedA.outcome).toBe("settled");
          expect(parsedB.outcome).toBe("already_processed");
          expect(parsedB.already_processed).toBe(true);
          // B had to wait for A's open transaction to release the order row lock.
          expect(elapsedB).toBeGreaterThan(500);

          const state = readState(fixture);
          expect(state.orderStatus).toBe("paid");
          expect(state.transactions).toHaveLength(1);
          expect(state.transactions[0]?.paymentId).toBe(paymentA);
          expect(state.enrollments).toHaveLength(1);
          expect(state.enrollments[0]?.status).toBe("active");
        } finally {
          await sessionA;
        }
      },
      30000
    );

    it("TC-006: unknown order creates no transactions or enrollments", () => {
      const before = sqlOk(
        `SELECT json_build_object(
          'transactions', (SELECT count(*)::int FROM public.payment_transactions),
          'enrollments', (SELECT count(*)::int FROM public.enrollments)
        );`
      );

      const result = processWebhookJson({
        gatewayOrderId: `rzp_unknown_${randomUUID()}`,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: `pay_${randomUUID()}`,
      });
      expect(result.outcome).toBe("order_not_found");

      const after = sqlOk(
        `SELECT json_build_object(
          'transactions', (SELECT count(*)::int FROM public.payment_transactions),
          'enrollments', (SELECT count(*)::int FROM public.enrollments)
        );`
      );
      expect(after).toBe(before);
    });

    it("TC-007: amount mismatch (lower or higher) performs no writes and does not poison valid retry", () => {
      const fixture = createFixture();
      const paymentId = `pay_${randomUUID()}`;

      const tooLow = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: paymentId,
        amountPaise: 199899,
      });
      expect(tooLow.outcome).toBe("amount_mismatch");

      const tooHigh = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: paymentId,
        amountPaise: 200000,
      });
      expect(tooHigh.outcome).toBe("amount_mismatch");

      let state = readState(fixture);
      expect(state.orderStatus).toBe("created");
      expect(state.transactions).toHaveLength(0);
      expect(state.enrollments).toHaveLength(0);

      const valid = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: paymentId,
        amountPaise: 199900,
      });
      expect(valid.outcome).toBe("settled");

      state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(1);
      expect(state.enrollments).toHaveLength(1);
    });

    it("TC-008: currency mismatch performs no writes", () => {
      const fixture = createFixture();
      const result = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: `pay_${randomUUID()}`,
        currency: "USD",
      });
      expect(result.outcome).toBe("currency_mismatch");

      const state = readState(fixture);
      expect(state.orderStatus).toBe("created");
      expect(state.transactions).toHaveLength(0);
      expect(state.enrollments).toHaveLength(0);
    });

    it.each([
      ["TC-009", "transaction insertion failure", "payment_transactions", "INSERT"],
      ["TC-010", "order status update failure", "payment_orders", "UPDATE"],
      ["TC-011", "enrollment activation failure", "enrollments", "INSERT"],
    ] as const)(
      "%s/%s rolls back all settlement writes completely (TC-012)",
      (_tc, _label, target, event) => {
        const fixture = createFixture();
        const triggerName = installFailureTrigger(target, event);
        try {
          const result = callProcessWebhook({
            gatewayOrderId: fixture.gatewayOrderId,
            webhookEventId: `evt_${randomUUID()}`,
            gatewayPaymentId: `pay_${randomUUID()}`,
          });

          expect(result.status).not.toBe(0);
          expect(result.stderr).toContain(`forced test failure on ${target}`);
        } finally {
          dropFailureTrigger(target, triggerName);
        }

        const state = readState(fixture);
        expect(state.orderStatus).toBe("created");
        expect(state.transactions).toHaveLength(0);
        expect(state.enrollments).toHaveLength(0);
      }
    );

    it("TC-013: after rollback, retrying the same event settles successfully exactly once", () => {
      const fixture = createFixture();
      const paymentId = `pay_${randomUUID()}`;
      const eventId = `evt_${randomUUID()}`;
      const triggerName = installFailureTrigger("enrollments", "INSERT");

      try {
        const failedAttempt = callProcessWebhook({
          gatewayOrderId: fixture.gatewayOrderId,
          webhookEventId: eventId,
          gatewayPaymentId: paymentId,
        });
        expect(failedAttempt.status).not.toBe(0);
      } finally {
        dropFailureTrigger("enrollments", triggerName);
      }

      let state = readState(fixture);
      expect(state.orderStatus).toBe("created");
      expect(state.transactions).toHaveLength(0);
      expect(state.enrollments).toHaveLength(0);

      const retry = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: eventId,
        gatewayPaymentId: paymentId,
      });
      expect(retry.outcome).toBe("settled");

      state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(1);
      expect(state.enrollments).toHaveLength(1);
      expect(state.enrollments[0]?.status).toBe("active");
    });

    it("TC-015: late payment.failed after successful settlement never downgrades the paid order", () => {
      const fixture = createFixture();
      const capturedPaymentId = `pay_${randomUUID()}`;

      const settled = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: capturedPaymentId,
      });
      expect(settled.outcome).toBe("settled");

      const lateFailed = processWebhookJson({
        eventType: "payment.failed",
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: `pay_${randomUUID()}`,
      });
      expect(lateFailed.outcome).toBe("failed_recorded");
      expect(lateFailed.order_status).toBe("paid");

      const state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(2);
      expect(state.transactions.map((t) => t.status).sort()).toEqual([
        "captured",
        "failed",
      ]);
      expect(state.enrollments).toHaveLength(1);
      expect(state.enrollments[0]?.status).toBe("active");
    });

    it("TC-016: valid captured payment after an earlier failed attempt settles the failed order", () => {
      const fixture = createFixture();

      const failedAttempt = processWebhookJson({
        eventType: "payment.failed",
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: `pay_${randomUUID()}`,
      });
      expect(failedAttempt.outcome).toBe("failed_recorded");
      expect(failedAttempt.order_status).toBe("failed");

      let state = readState(fixture);
      expect(state.orderStatus).toBe("failed");
      expect(state.transactions).toHaveLength(1);
      expect(state.transactions[0]?.status).toBe("failed");
      expect(state.enrollments).toHaveLength(0);

      const captured = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: `pay_${randomUUID()}`,
      });
      expect(captured.outcome).toBe("settled");
      expect(captured.order_status).toBe("paid");

      state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions.map((t) => t.status).sort()).toEqual([
        "captured",
        "failed",
      ]);
      expect(state.enrollments).toHaveLength(1);
      expect(state.enrollments[0]?.status).toBe("active");
    });

    it("TC-017/TC-023: existing active enrollment and student progress are preserved", () => {
      const fixture = createFixture();
      const enrollmentId = randomUUID();
      const moduleId = randomUUID();
      const lessonId = randomUUID();
      const completedAt = "2026-01-15T10:00:00.000Z";

      sqlOk(`
        INSERT INTO public.course_modules (id, course_id, title, sort_order)
        VALUES (${quoteSql(moduleId)}, ${quoteSql(fixture.courseId)}, 'Module 1', 1);

        INSERT INTO public.lessons (
          id, module_id, title, content_type, sort_order
        )
        VALUES (
          ${quoteSql(lessonId)}, ${quoteSql(moduleId)}, 'Lesson 1', 'article', 1
        );

        INSERT INTO public.enrollments (
          id, student_id, course_id, status, progress_percent
        )
        VALUES (
          ${quoteSql(enrollmentId)},
          ${quoteSql(fixture.studentId)},
          ${quoteSql(fixture.courseId)},
          'active',
          60
        );

        INSERT INTO public.lesson_progress (
          enrollment_id, lesson_id, is_completed, completed_at
        )
        VALUES (
          ${quoteSql(enrollmentId)},
          ${quoteSql(lessonId)},
          true,
          ${quoteSql(completedAt)}
        );
      `);

      const result = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: `pay_${randomUUID()}`,
      });

      expect(result.outcome).toBe("settled");
      expect(result.enrollment_id).toBe(enrollmentId);
      expect(result.enrollment_status).toBe("active");

      const state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(1);
      expect(state.enrollments).toHaveLength(1);
      expect(state.enrollments[0]).toMatchObject({
        id: enrollmentId,
        status: "active",
        progress: 60,
      });

      const progressRows = JSON.parse(
        sqlOk(
          `SELECT json_agg(json_build_object(
            'lessonId', lesson_id,
            'isCompleted', is_completed,
            'completedAt', completed_at
          )) FROM public.lesson_progress
          WHERE enrollment_id = ${quoteSql(enrollmentId)};`
        )
      ) as Array<{ lessonId: string; isCompleted: boolean; completedAt: string }>;
      expect(progressRows).toHaveLength(1);
      expect(progressRows[0]?.lessonId).toBe(lessonId);
      expect(progressRows[0]?.isCompleted).toBe(true);
      expect(new Date(progressRows[0]?.completedAt ?? 0).toISOString()).toBe(
        completedAt
      );
    });

    it("TC-018: existing completed enrollment is not downgraded to active", () => {
      const fixture = createFixture();
      const enrollmentId = randomUUID();
      sqlOk(`
        INSERT INTO public.enrollments (
          id, student_id, course_id, status, progress_percent, completed_at
        )
        VALUES (
          ${quoteSql(enrollmentId)},
          ${quoteSql(fixture.studentId)},
          ${quoteSql(fixture.courseId)},
          'completed',
          100,
          now()
        );
      `);
      const before = readState(fixture).enrollments[0];

      const result = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: `pay_${randomUUID()}`,
      });
      expect(result.outcome).toBe("settled");
      expect(result.enrollment_id).toBe(enrollmentId);
      expect(result.enrollment_status).toBe("completed");

      const state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(1);
      expect(state.enrollments).toHaveLength(1);
      expect(state.enrollments[0]).toEqual(before);
      expect(state.enrollments[0]).toMatchObject({
        status: "completed",
        progress: 100,
      });
      expect(state.enrollments[0]?.completedAt).not.toBeNull();
    });

    it("TC-022: conflicting duplicate payment data is rejected without side effects", () => {
      const fixtureA = createFixture();
      const fixtureB = createFixture();
      const sharedPaymentId = `pay_${randomUUID()}`;

      const settledA = processWebhookJson({
        gatewayOrderId: fixtureA.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: sharedPaymentId,
      });
      expect(settledA.outcome).toBe("settled");

      const conflictB = processWebhookJson({
        gatewayOrderId: fixtureB.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: sharedPaymentId,
      });
      expect(conflictB.outcome).toBe("conflict");

      const stateA = readState(fixtureA);
      const stateB = readState(fixtureB);
      expect(stateA.orderStatus).toBe("paid");
      expect(stateA.transactions).toHaveLength(1);
      expect(stateA.enrollments).toHaveLength(1);

      expect(stateB.orderStatus).toBe("created");
      expect(stateB.transactions).toHaveLength(0);
      expect(stateB.enrollments).toHaveLength(0);
    });

    it("TC-021: anonymous/authenticated roles cannot execute settlement; service_role can", () => {
      const fixture = createFixture();
      const signature =
        "public.process_razorpay_payment_webhook(text,text,text,text,integer,text,jsonb)";

      const privileges = JSON.parse(
        sqlOk(
          `SELECT json_build_object(
            'anon', has_function_privilege('anon', ${quoteSql(signature)}, 'EXECUTE'),
            'authenticated', has_function_privilege('authenticated', ${quoteSql(signature)}, 'EXECUTE'),
            'service_role', has_function_privilege('service_role', ${quoteSql(signature)}, 'EXECUTE')
          );`
        )
      ) as Record<string, boolean>;

      expect(privileges.anon).toBe(false);
      expect(privileges.authenticated).toBe(false);
      expect(privileges.service_role).toBe(true);

      for (const role of ["anon", "authenticated"] as const) {
        const denied = callProcessWebhook({
          gatewayOrderId: fixture.gatewayOrderId,
          webhookEventId: `evt_${randomUUID()}`,
          gatewayPaymentId: `pay_${randomUUID()}`,
          role,
        });
        expect(denied.status).not.toBe(0);
        expect(denied.stderr).toMatch(/permission denied/i);
      }

      let state = readState(fixture);
      expect(state.orderStatus).toBe("created");
      expect(state.transactions).toHaveLength(0);
      expect(state.enrollments).toHaveLength(0);

      const allowed = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: `pay_${randomUUID()}`,
        role: "service_role",
      });
      expect(allowed.outcome).toBe("settled");

      state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(1);
      expect(state.enrollments).toHaveLength(1);
    });

    it("TC-024: database constraints reject duplicate records, invalid values, and invalid transitions", () => {
      const fixture = createFixture();
      const paymentId = `pay_${randomUUID()}`;
      const eventId = `evt_${randomUUID()}`;

      const settled = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: eventId,
        gatewayPaymentId: paymentId,
      });
      expect(settled.outcome).toBe("settled");

      const duplicatePaymentInsert = runPsql(`
        INSERT INTO public.payment_transactions (
          order_id, gateway_payment_id, webhook_event_id, amount_paise,
          status, signature_verified, raw_event_summary
        )
        VALUES (
          ${quoteSql(fixture.orderId)},
          ${quoteSql(paymentId)},
          ${quoteSql(`evt_${randomUUID()}`)},
          199900,
          'captured',
          true,
          '{}'::jsonb
        );
      `);
      expect(duplicatePaymentInsert.status).not.toBe(0);
      expect(duplicatePaymentInsert.stderr).toMatch(/duplicate key value/i);

      const duplicateEventInsert = runPsql(`
        INSERT INTO public.payment_transactions (
          order_id, gateway_payment_id, webhook_event_id, amount_paise,
          status, signature_verified, raw_event_summary
        )
        VALUES (
          ${quoteSql(fixture.orderId)},
          ${quoteSql(`pay_${randomUUID()}`)},
          ${quoteSql(eventId)},
          199900,
          'captured',
          true,
          '{}'::jsonb
        );
      `);
      expect(duplicateEventInsert.status).not.toBe(0);
      expect(duplicateEventInsert.stderr).toMatch(/duplicate key value/i);

      const invalidAmountInsert = runPsql(`
        INSERT INTO public.payment_transactions (
          order_id, gateway_payment_id, webhook_event_id, amount_paise,
          status, signature_verified, raw_event_summary
        )
        VALUES (
          ${quoteSql(fixture.orderId)},
          ${quoteSql(`pay_${randomUUID()}`)},
          ${quoteSql(`evt_${randomUUID()}`)},
          0,
          'failed',
          true,
          '{}'::jsonb
        );
      `);
      expect(invalidAmountInsert.status).not.toBe(0);
      expect(invalidAmountInsert.stderr).toMatch(/violates check constraint/i);

      const invalidTransactionStatus = runPsql(`
        INSERT INTO public.payment_transactions (
          order_id, gateway_payment_id, webhook_event_id, amount_paise,
          status, signature_verified, raw_event_summary
        )
        VALUES (
          ${quoteSql(fixture.orderId)},
          ${quoteSql(`pay_${randomUUID()}`)},
          ${quoteSql(`evt_${randomUUID()}`)},
          199900,
          'pending',
          true,
          '{}'::jsonb
        );
      `);
      expect(invalidTransactionStatus.status).not.toBe(0);
      expect(invalidTransactionStatus.stderr).toMatch(/violates check constraint/i);

      const downgradeAttempt = runPsql(`
        UPDATE public.payment_orders
        SET status = 'failed'
        WHERE id = ${quoteSql(fixture.orderId)};
      `);
      expect(downgradeAttempt.status).not.toBe(0);
      expect(downgradeAttempt.stderr).toMatch(/Invalid payment order status transition/i);

      const invalidOrderStatus = runPsql(`
        UPDATE public.payment_orders
        SET status = 'pending'
        WHERE id = ${quoteSql(fixture.orderId)};
      `);
      expect(invalidOrderStatus.status).not.toBe(0);
      expect(invalidOrderStatus.stderr).toMatch(/Invalid payment order status transition/i);

      const duplicateEnrollment = runPsql(`
        INSERT INTO public.enrollments (student_id, course_id, status, progress_percent)
        VALUES (
          ${quoteSql(fixture.studentId)},
          ${quoteSql(fixture.courseId)},
          'active',
          0
        );
      `);
      expect(duplicateEnrollment.status).not.toBe(0);
      expect(duplicateEnrollment.stderr).toMatch(/duplicate key value/i);

      const state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(1);
      expect(state.enrollments).toHaveLength(1);
    });

    it("TC-026: captured payment settles an expired order and activates enrollment", () => {
      const fixture = createFixture({ orderStatus: "expired" });
      const paymentId = `pay_${randomUUID()}`;
      const eventId = `evt_${randomUUID()}`;

      const result = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: eventId,
        gatewayPaymentId: paymentId,
        amountPaise: 199900,
        currency: "INR",
      });

      expect(result).toMatchObject({
        outcome: "settled",
        order_id: fixture.orderId,
        order_status: "paid",
        enrollment_status: "active",
        already_processed: false,
      });

      const state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toEqual([
        { status: "captured", paymentId, amount: 199900, eventId },
      ]);
      expect(state.enrollments).toHaveLength(1);
      expect(state.enrollments[0]).toMatchObject({
        id: result.enrollment_id,
        status: "active",
        progress: 0,
      });
    });

    it("TC-027: captured payment on a refunded order is rejected with no writes", () => {
      const fixture = createFixture();
      const firstPaymentId = `pay_${randomUUID()}`;
      const first = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: firstPaymentId,
      });
      expect(first.outcome).toBe("settled");

      const enrollmentBefore = readState(fixture).enrollments;
      sqlOk(`
        UPDATE public.payment_orders
        SET status = 'refunded'
        WHERE id = ${quoteSql(fixture.orderId)};

        UPDATE public.payment_transactions
        SET status = 'refunded'
        WHERE order_id = ${quoteSql(fixture.orderId)};
      `);

      const secondPaymentId = `pay_${randomUUID()}`;
      const result = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: secondPaymentId,
      });

      expect(result).toMatchObject({
        outcome: "invalid_state",
        order_id: fixture.orderId,
        order_status: "refunded",
      });

      const state = readState(fixture);
      expect(state.orderStatus).toBe("refunded");
      expect(state.transactions).toHaveLength(1);
      expect(state.transactions[0]).toMatchObject({
        status: "refunded",
        paymentId: firstPaymentId,
      });
      expect(state.enrollments).toEqual(enrollmentBefore);
    });

    it("TC-028: distinct captured payment on an already-paid order is recorded for reconciliation without mutating settlement or enrollment", () => {
      const fixture = createFixture();
      const firstPaymentId = `pay_${randomUUID()}`;
      const firstEventId = `evt_${randomUUID()}`;
      const first = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: firstEventId,
        gatewayPaymentId: firstPaymentId,
      });
      expect(first.outcome).toBe("settled");
      const enrollmentBefore = readState(fixture).enrollments;

      const secondPaymentId = `pay_${randomUUID()}`;
      const secondEventId = `evt_${randomUUID()}`;
      const second = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: secondEventId,
        gatewayPaymentId: secondPaymentId,
      });

      expect(second).toMatchObject({
        outcome: "reconciliation_required",
        reason: "distinct_capture_on_paid_order",
        order_id: fixture.orderId,
        student_id: fixture.studentId,
        course_id: fixture.courseId,
        order_status: "paid",
        existing_transaction_id: first.transaction_id,
        enrollment_id: first.enrollment_id,
        enrollment_status: "active",
        amount_paise: 199900,
        currency: "INR",
        amount_matches_order: true,
        currency_matches_order: true,
        already_processed: false,
      });
      expect(second.transaction_id).toBeTruthy();
      expect(second.transaction_id).not.toBe(first.transaction_id);

      const state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(2);
      expect(state.enrollments).toEqual(enrollmentBefore);
      expect(state.enrollments).toHaveLength(1);

      const details = readTransactionDetails(fixture);
      const firstTx = details.find((t) => t.paymentId === firstPaymentId);
      const secondTx = details.find((t) => t.paymentId === secondPaymentId);
      expect(firstTx).toMatchObject({
        status: "captured",
        amount: 199900,
        eventId: firstEventId,
      });
      expect(firstTx?.rawSummary.reconciliationRequired).toBeUndefined();
      expect(secondTx).toMatchObject({
        id: second.transaction_id,
        status: "captured",
        amount: 199900,
        eventId: secondEventId,
      });
      expect(secondTx?.rawSummary).toMatchObject({
        currency: "INR",
        amountPaise: 199900,
        reconciliationRequired: true,
        reconciliationReason: "distinct_capture_on_paid_order",
        existingCapturedTransactionId: first.transaction_id,
        amountMatchesOrder: true,
        currencyMatchesOrder: true,
      });

      const findings = runAuditScript();
      expect(checkCodesForFixture(findings, fixture)).toEqual([
        "multiple_captured_payments_for_order",
        "reconciliation_required_capture",
      ]);
    });

    it("TC-029: repeated delivery of the same reconciliation capture is deduplicated", () => {
      const fixture = createFixture();
      const first = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: `pay_${randomUUID()}`,
      });
      expect(first.outcome).toBe("settled");

      const secondPaymentId = `pay_${randomUUID()}`;
      const secondEventId = `evt_${randomUUID()}`;
      const second = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: secondEventId,
        gatewayPaymentId: secondPaymentId,
      });
      expect(second.outcome).toBe("reconciliation_required");

      const replaySameEvent = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: secondEventId,
        gatewayPaymentId: secondPaymentId,
      });
      expect(replaySameEvent).toMatchObject({
        outcome: "already_processed",
        already_processed: true,
        transaction_id: second.transaction_id,
        order_id: fixture.orderId,
        order_status: "paid",
      });

      const replaySamePaymentNewEvent = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: secondPaymentId,
      });
      expect(replaySamePaymentNewEvent).toMatchObject({
        outcome: "already_processed",
        already_processed: true,
        transaction_id: second.transaction_id,
        order_id: fixture.orderId,
        order_status: "paid",
      });

      const state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(2);
      expect(state.enrollments).toHaveLength(1);

      const details = readTransactionDetails(fixture);
      const flagged = details.filter(
        (t) => t.rawSummary.reconciliationRequired === true
      );
      expect(flagged).toHaveLength(1);
      expect(flagged[0]?.paymentId).toBe(secondPaymentId);

      const findings = runAuditScript();
      expect(
        findings.filter(
          (f) =>
            f.order_id === fixture.orderId &&
            f.check_code === "multiple_captured_payments_for_order"
        )
      ).toHaveLength(1);
      expect(checkCodesForFixture(findings, fixture)).toEqual([
        "multiple_captured_payments_for_order",
        "reconciliation_required_capture",
      ]);
    });

    it(
      "TC-030: concurrent distinct captures on one order serialize; one settles and the other is durably recorded for reconciliation",
      async () => {
        const fixture = createFixture();
        const paymentA = `pay_${randomUUID()}`;
        const eventA = `evt_${randomUUID()}`;
        const paymentB = `pay_${randomUUID()}`;
        const eventB = `evt_${randomUUID()}`;
        const sleepSeconds = 2.0;

        const sessionA = spawnPsqlAsync(`
          BEGIN;
          SELECT 'A_RESULT:' || public.process_razorpay_payment_webhook(
            'payment.captured',
            ${quoteSql(fixture.gatewayOrderId)},
            ${quoteSql(paymentA)},
            ${quoteSql(eventA)},
            199900,
            'INR',
            '{}'::jsonb
          )::text;
          SELECT pg_sleep(${sleepSeconds.toFixed(1)});
          COMMIT;
        `);

        try {
          await waitForSleepingSession(sleepSeconds);

          const startedB = Date.now();
          const resultB = await spawnPsqlAsync(`
            SELECT 'B_RESULT:' || public.process_razorpay_payment_webhook(
              'payment.captured',
              ${quoteSql(fixture.gatewayOrderId)},
              ${quoteSql(paymentB)},
              ${quoteSql(eventB)},
              199900,
              'INR',
              '{}'::jsonb
            )::text;
          `);
          const elapsedB = Date.now() - startedB;

          const resultA = await sessionA;
          expect(resultA.status).toBe(0);
          expect(resultB.status).toBe(0);

          const parsedA = extractMarkedResult(resultA.stdout, "A_RESULT");
          const parsedB = extractMarkedResult(resultB.stdout, "B_RESULT");

          expect(parsedA.outcome).toBe("settled");
          expect(parsedB).toMatchObject({
            outcome: "reconciliation_required",
            reason: "distinct_capture_on_paid_order",
            order_status: "paid",
            existing_transaction_id: parsedA.transaction_id,
            already_processed: false,
          });
          expect(parsedB.transaction_id).toBeTruthy();
          expect(parsedB.transaction_id).not.toBe(parsedA.transaction_id);
          expect(elapsedB).toBeGreaterThan(500);

          const state = readState(fixture);
          expect(state.orderStatus).toBe("paid");
          expect(state.transactions).toHaveLength(2);
          expect(state.transactions.map((t) => t.paymentId).sort()).toEqual(
            [paymentA, paymentB].sort()
          );
          expect(state.enrollments).toHaveLength(1);
          expect(state.enrollments[0]?.status).toBe("active");

          const details = readTransactionDetails(fixture);
          const flagged = details.filter(
            (t) => t.rawSummary.reconciliationRequired === true
          );
          expect(flagged).toHaveLength(1);
          expect(flagged[0]?.paymentId).toBe(paymentB);
        } finally {
          await sessionA;
        }
      },
      30000
    );

    it("TC-031: historical captured transaction without enrollment is detected and never auto-corrected", () => {
      const fixture = createFixture();
      const paymentId = `pay_${randomUUID()}`;
      const eventId = `evt_${randomUUID()}`;
      const seededTxId = seedTransaction(fixture, {
        status: "captured",
        amountPaise: 199900,
        paymentId,
        eventId,
      });

      let findings = runAuditScript();
      expect(
        checkCodesForFixture(findings, fixture, [seededTxId])
      ).toEqual([
        "captured_transaction_without_expected_enrollment",
        "captured_transaction_without_paid_order",
      ]);

      const stateBefore = readState(fixture);
      expect(stateBefore.orderStatus).toBe("created");
      expect(stateBefore.transactions).toHaveLength(1);
      expect(stateBefore.enrollments).toHaveLength(0);

      const replay = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: eventId,
        gatewayPaymentId: paymentId,
      });
      expect(replay).toMatchObject({
        outcome: "already_processed",
        already_processed: true,
        order_id: fixture.orderId,
        transaction_id: seededTxId,
        order_status: "created",
      });
      expect(replay.enrollment_id ?? null).toBeNull();

      const stateAfter = readState(fixture);
      expect(stateAfter).toEqual(stateBefore);

      findings = runAuditScript();
      expect(
        checkCodesForFixture(findings, fixture, [seededTxId])
      ).toEqual([
        "captured_transaction_without_expected_enrollment",
        "captured_transaction_without_paid_order",
      ]);
    });

    it("TC-032: historical paid order without captured transaction is detected and a new capture is durably reconciled", () => {
      const fixture = createFixture({ orderStatus: "paid" });
      const enrollmentId = seedEnrollment(fixture, {
        status: "active",
        progressPercent: 40,
      });
      const enrollmentBefore = readState(fixture).enrollments;

      let findings = runAuditScript();
      expect(checkCodesForFixture(findings, fixture)).toEqual([
        "paid_order_without_captured_transaction",
      ]);

      const paymentId = `pay_${randomUUID()}`;
      const eventId = `evt_${randomUUID()}`;
      const result = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: eventId,
        gatewayPaymentId: paymentId,
      });

      expect(result).toMatchObject({
        outcome: "reconciliation_required",
        reason: "capture_on_paid_order_without_existing_capture",
        order_id: fixture.orderId,
        order_status: "paid",
        existing_transaction_id: null,
        enrollment_id: enrollmentId,
        enrollment_status: "active",
        amount_matches_order: true,
        currency_matches_order: true,
        already_processed: false,
      });

      const state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(1);
      expect(state.transactions[0]).toMatchObject({
        status: "captured",
        paymentId,
        eventId,
        amount: 199900,
      });
      expect(state.enrollments).toEqual(enrollmentBefore);
      expect(state.enrollments).toHaveLength(1);
      expect(state.enrollments[0]).toMatchObject({
        id: enrollmentId,
        status: "active",
        progress: 40,
      });

      const details = readTransactionDetails(fixture);
      expect(details).toHaveLength(1);
      expect(details[0]?.id).toBe(result.transaction_id);
      expect(details[0]?.rawSummary).toMatchObject({
        reconciliationRequired: true,
        reconciliationReason: "capture_on_paid_order_without_existing_capture",
        existingCapturedTransactionId: null,
        amountMatchesOrder: true,
        currencyMatchesOrder: true,
      });

      findings = runAuditScript();
      expect(checkCodesForFixture(findings, fixture)).toEqual([
        "reconciliation_required_capture",
      ]);
    });

    it("TC-033: reconciliation record creation failure rolls back cleanly and retry records the capture once", () => {
      const fixture = createFixture();
      const firstPaymentId = `pay_${randomUUID()}`;
      const first = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: firstPaymentId,
      });
      expect(first.outcome).toBe("settled");
      const stateBefore = readState(fixture);

      const secondPaymentId = `pay_${randomUUID()}`;
      const secondEventId = `evt_${randomUUID()}`;
      sqlOk(`
        CREATE OR REPLACE FUNCTION public.zz_test_fail_reconciliation_fn()
        RETURNS trigger
        LANGUAGE plpgsql
        AS $$
        BEGIN
          IF NEW.raw_event_summary ->> 'reconciliationRequired' = 'true' THEN
            RAISE EXCEPTION 'forced test failure on reconciliation record';
          END IF;
          RETURN NEW;
        END;
        $$;

        DROP TRIGGER IF EXISTS zz_test_fail_reconciliation ON public.payment_transactions;
        CREATE TRIGGER zz_test_fail_reconciliation
          BEFORE INSERT ON public.payment_transactions
          FOR EACH ROW EXECUTE FUNCTION public.zz_test_fail_reconciliation_fn();
      `);

      try {
        const failedAttempt = callProcessWebhook({
          gatewayOrderId: fixture.gatewayOrderId,
          webhookEventId: secondEventId,
          gatewayPaymentId: secondPaymentId,
        });
        expect(failedAttempt.status).not.toBe(0);
        expect(failedAttempt.stderr).toContain(
          "forced test failure on reconciliation record"
        );
      } finally {
        sqlOk(`
          DROP TRIGGER IF EXISTS zz_test_fail_reconciliation ON public.payment_transactions;
          DROP FUNCTION IF EXISTS public.zz_test_fail_reconciliation_fn();
        `);
      }

      let state = readState(fixture);
      expect(state).toEqual(stateBefore);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(1);
      expect(state.transactions[0]?.paymentId).toBe(firstPaymentId);
      expect(state.enrollments).toHaveLength(1);

      const retry = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: secondEventId,
        gatewayPaymentId: secondPaymentId,
      });
      expect(retry).toMatchObject({
        outcome: "reconciliation_required",
        reason: "distinct_capture_on_paid_order",
        order_status: "paid",
        existing_transaction_id: first.transaction_id,
        already_processed: false,
      });

      state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(2);
      expect(state.transactions.map((t) => t.paymentId).sort()).toEqual(
        [firstPaymentId, secondPaymentId].sort()
      );
      expect(state.enrollments).toHaveLength(1);
    });

    it("TC-034: completed enrollment and learning progress remain intact through settlement and reconciliation", () => {
      const fixture = createFixture();
      const lessonId = seedLesson(fixture.courseId);
      const completedAt = "2026-01-15T10:00:00.000Z";
      const enrollmentId = seedEnrollment(fixture, {
        status: "completed",
        progressPercent: 100,
        completedAt,
      });
      sqlOk(`
        INSERT INTO public.lesson_progress (
          enrollment_id, lesson_id, is_completed, completed_at
        )
        VALUES (
          ${quoteSql(enrollmentId)},
          ${quoteSql(lessonId)},
          true,
          ${quoteSql(completedAt)}::timestamptz
        );
      `);

      const enrollmentBefore = readState(fixture).enrollments;
      const progressBefore = readLessonProgress(enrollmentId);
      expect(enrollmentBefore).toHaveLength(1);
      expect(progressBefore).toHaveLength(1);
      expect(progressBefore[0]?.isCompleted).toBe(true);

      const first = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: `pay_${randomUUID()}`,
      });
      expect(first).toMatchObject({
        outcome: "settled",
        enrollment_id: enrollmentId,
        enrollment_status: "completed",
      });

      let state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(1);
      expect(state.enrollments).toEqual(enrollmentBefore);
      expect(readLessonProgress(enrollmentId)).toEqual(progressBefore);

      const second = processWebhookJson({
        gatewayOrderId: fixture.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: `pay_${randomUUID()}`,
      });
      expect(second).toMatchObject({
        outcome: "reconciliation_required",
        enrollment_id: enrollmentId,
        enrollment_status: "completed",
      });

      state = readState(fixture);
      expect(state.orderStatus).toBe("paid");
      expect(state.transactions).toHaveLength(2);
      expect(state.enrollments).toEqual(enrollmentBefore);
      expect(state.enrollments).toHaveLength(1);
      expect(state.enrollments[0]).toMatchObject({
        id: enrollmentId,
        status: "completed",
        progress: 100,
      });
      expect(state.enrollments[0]?.completedAt).not.toBeNull();
      expect(readLessonProgress(enrollmentId)).toEqual(progressBefore);
    });

    it("TC-035: historical audit script is SELECT-only and accurately classifies valid and inconsistent fixtures", () => {
      const scriptSource = readFileSync(AUDIT_SCRIPT_PATH, "utf8");
      const sqlWithoutComments = scriptSource
        .split(/\r?\n/)
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n");
      expect(sqlWithoutComments).not.toMatch(
        /\b(INSERT|UPDATE|DELETE|ALTER|DROP|CREATE|TRUNCATE|GRANT|REVOKE)\b/i
      );
      expect(sqlWithoutComments).toMatch(/^\s*WITH\b/i);

      // Valid fixtures that must never produce findings.
      const validCreated = createFixture();
      const validFailed = createFixture();
      const failedAttempt = processWebhookJson({
        eventType: "payment.failed",
        gatewayOrderId: validFailed.gatewayOrderId,
        webhookEventId: `evt_${randomUUID()}`,
        gatewayPaymentId: `pay_${randomUUID()}`,
      });
      expect(failedAttempt.outcome).toBe("failed_recorded");
      const validExpired = createFixture({ orderStatus: "expired" });

      const validSettled = createFixture();
      expect(
        processWebhookJson({
          gatewayOrderId: validSettled.gatewayOrderId,
          webhookEventId: `evt_${randomUUID()}`,
          gatewayPaymentId: `pay_${randomUUID()}`,
        }).outcome
      ).toBe("settled");

      const validRefunded = createFixture();
      expect(
        processWebhookJson({
          gatewayOrderId: validRefunded.gatewayOrderId,
          webhookEventId: `evt_${randomUUID()}`,
          gatewayPaymentId: `pay_${randomUUID()}`,
        }).outcome
      ).toBe("settled");
      sqlOk(`
        UPDATE public.payment_orders
        SET status = 'refunded'
        WHERE id = ${quoteSql(validRefunded.orderId)};

        UPDATE public.enrollments
        SET status = 'revoked'
        WHERE student_id = ${quoteSql(validRefunded.studentId)}
          AND course_id = ${quoteSql(validRefunded.courseId)};
      `);

      // Inconsistent fixtures.
      const capturedNoPaid = createFixture();
      seedEnrollment(capturedNoPaid);
      const capturedNoPaidPayment = `pay_${randomUUID()}`;
      seedTransaction(capturedNoPaid, {
        paymentId: capturedNoPaidPayment,
        rawSummary: captureSummary(capturedNoPaid, capturedNoPaidPayment),
      });

      const paidNoTx = createFixture({ orderStatus: "paid" });
      seedEnrollment(paidNoTx, { progressPercent: 10 });

      const paidNoEnrollment = createFixture({ orderStatus: "paid" });
      const paidNoEnrollmentPayment = `pay_${randomUUID()}`;
      seedTransaction(paidNoEnrollment, {
        paymentId: paidNoEnrollmentPayment,
        rawSummary: captureSummary(paidNoEnrollment, paidNoEnrollmentPayment),
      });

      const multipleCaptures = createFixture();
      expect(
        processWebhookJson({
          gatewayOrderId: multipleCaptures.gatewayOrderId,
          webhookEventId: `evt_${randomUUID()}`,
          gatewayPaymentId: `pay_${randomUUID()}`,
        }).outcome
      ).toBe("settled");
      expect(
        processWebhookJson({
          gatewayOrderId: multipleCaptures.gatewayOrderId,
          webhookEventId: `evt_${randomUUID()}`,
          gatewayPaymentId: `pay_${randomUUID()}`,
        }).outcome
      ).toBe("reconciliation_required");

      const amountMismatch = createFixture({ orderStatus: "paid" });
      seedEnrollment(amountMismatch);
      const amountMismatchPayment = `pay_${randomUUID()}`;
      seedTransaction(amountMismatch, {
        amountPaise: 150000,
        paymentId: amountMismatchPayment,
        rawSummary: captureSummary(amountMismatch, amountMismatchPayment, {
          amountPaise: 150000,
        }),
      });

      const currencyMismatch = createFixture({ orderStatus: "paid" });
      seedEnrollment(currencyMismatch);
      const currencyMismatchPayment = `pay_${randomUUID()}`;
      seedTransaction(currencyMismatch, {
        paymentId: currencyMismatchPayment,
        rawSummary: captureSummary(currencyMismatch, currencyMismatchPayment, {
          currency: "USD",
        }),
      });

      const ownershipMismatch = createFixture({ orderStatus: "paid" });
      const ownershipEnrollmentId = seedEnrollment(ownershipMismatch);
      const ownershipPayment = `pay_${randomUUID()}`;
      seedTransaction(ownershipMismatch, {
        paymentId: ownershipPayment,
        rawSummary: captureSummary(ownershipMismatch, ownershipPayment),
      });
      const otherCourseFixture = createFixture();
      const foreignLessonId = seedLesson(otherCourseFixture.courseId);
      sqlOk(`
        INSERT INTO public.lesson_progress (
          enrollment_id, lesson_id, is_completed, completed_at
        )
        VALUES (
          ${quoteSql(ownershipEnrollmentId)},
          ${quoteSql(foreignLessonId)},
          true,
          now()
        );
      `);

      const referenceMismatch = createFixture({ orderStatus: "paid" });
      seedEnrollment(referenceMismatch);
      const referenceMismatchPayment = `pay_${randomUUID()}`;
      seedTransaction(referenceMismatch, {
        paymentId: referenceMismatchPayment,
        rawSummary: captureSummary(
          referenceMismatch,
          referenceMismatchPayment,
          { gatewayOrderId: `rzp_wrong_${randomUUID()}` }
        ),
      });

      const countsBefore = tableRowCounts();
      const findings = runAuditScript();
      const readOnlyFindings = runAuditScriptReadOnly();
      const countsAfter = tableRowCounts();
      expect(countsAfter).toEqual(countsBefore);
      expect(readOnlyFindings).toEqual(findings);

      const expectations: Array<[Fixture, string[]]> = [
        [validCreated, []],
        [validFailed, []],
        [validExpired, []],
        [validSettled, []],
        [validRefunded, []],
        [capturedNoPaid, ["captured_transaction_without_paid_order"]],
        [paidNoTx, ["paid_order_without_captured_transaction"]],
        [
          paidNoEnrollment,
          [
            "captured_transaction_without_expected_enrollment",
            "paid_order_without_expected_enrollment",
          ],
        ],
        [
          multipleCaptures,
          [
            "multiple_captured_payments_for_order",
            "reconciliation_required_capture",
          ],
        ],
        [amountMismatch, ["captured_amount_mismatch"]],
        [currencyMismatch, ["captured_currency_mismatch"]],
        [ownershipMismatch, ["enrollment_progress_course_mismatch"]],
        [referenceMismatch, ["transaction_reference_mismatch"]],
      ];

      for (const [fixture, expectedCodes] of expectations) {
        expect({
          orderId: fixture.orderId,
          codes: checkCodesForFixture(findings, fixture),
        }).toEqual({ orderId: fixture.orderId, codes: expectedCodes });
      }
    }, 30000);
  }
);
