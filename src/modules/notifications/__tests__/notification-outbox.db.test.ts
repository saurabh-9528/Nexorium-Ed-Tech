import { describe, expect, it } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const TEST_DATABASE_URL = process.env.NEXORIUM_TEST_DATABASE_URL?.trim();
const PSQL_PATH = process.env.NEXORIUM_PSQL_PATH?.trim() || "psql";
const PSQL_ARGS = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"];

function sqlString(value: string): string {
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

function runPsqlAsync(sql: string): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(PSQL_PATH, [...PSQL_ARGS, TEST_DATABASE_URL!], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => (stdout += String(c)));
    child.stderr.on("data", (c) => (stderr += String(c)));
    child.on("close", (status) =>
      resolve({ status, stdout: stdout.trim(), stderr: stderr.trim() })
    );
    child.stdin.write(sql);
    child.stdin.end();
  });
}

describe.skipIf(!TEST_DATABASE_URL)("BUG-032 / P2-T07-F1 notification_outbox real PostgreSQL", () => {
  it("enforces idempotency uniqueness, FOR UPDATE SKIP LOCKED concurrent worker claims, and lease expiry recovery", async () => {
    const userId = randomUUID();
    execSql(`
      INSERT INTO auth.users (id, email) VALUES
        (${sqlString(userId)}, ${sqlString(`notif_${userId.slice(0, 8)}@test.nexorium.in`)});
    `);

    const idemKey = `assignment.graded:${randomUUID()}:${userId}:email`;
    execSql(`
      INSERT INTO public.notification_outbox (event_type, recipient_user_id, delivery_channel, template_key, payload, idempotency_key)
      VALUES ('assignment.graded', ${sqlString(userId)}, 'email', 'assignment_graded', '{"score":90}'::jsonb, ${sqlString(idemKey)});
    `);

    // Duplicate idempotency key is rejected by unique constraint
    const dup = spawnSync(PSQL_PATH, [...PSQL_ARGS, TEST_DATABASE_URL!], {
      input: `
        INSERT INTO public.notification_outbox (event_type, recipient_user_id, delivery_channel, template_key, payload, idempotency_key)
        VALUES ('assignment.graded', ${sqlString(userId)}, 'email', 'assignment_graded', '{"score":90}'::jsonb, ${sqlString(idemKey)});
      `,
      encoding: "utf8",
    });
    expect(dup.status).not.toBe(0);

    // 5 concurrent workers claim simultaneously -> exactly 1 worker claims the row
    const workers = await Promise.all(
      Array.from({ length: 5 }, () =>
        runPsqlAsync(`SELECT coalesce(count(*)::text, '0') FROM public.claim_notification_outbox_batch(10, 60);`)
      )
    );
    const totalClaimed = workers.reduce((sum, w) => sum + Number(w.stdout || "0"), 0);
    expect(totalClaimed).toBe(1);

    // Simulate expired processing lease -> next claim recovers the abandoned row
    execSql(`
      UPDATE public.notification_outbox
      SET locked_until = now() - interval '5 seconds'
      WHERE idempotency_key = ${sqlString(idemKey)};
    `);
    const recoveredCount = execSql(
      `SELECT count(*)::text FROM public.claim_notification_outbox_batch(10, 60);`
    );
    expect(recoveredCount).toBe("1");

    const attemptCount = execSql(
      `SELECT attempt_count::text FROM public.notification_outbox WHERE idempotency_key = ${sqlString(idemKey)};`
    );
    expect(attemptCount).toBe("2");
  });
});
