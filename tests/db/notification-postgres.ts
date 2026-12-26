import { spawn } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { SupabaseNotificationOutboxRepository } from "../../src/modules/notifications/repositories/notification-outbox.repository";

// Test transport only. Do not accept remote hosts, libpq query overrides or a shared DB.
export function sql(statement: string): Promise<string> {
  const url = process.env.NEXORIUM_TEST_DATABASE_URL ?? "";
  if (!/^postgresql:\/\/postgres@127\.0\.0\.1:\d{4,5}\/\w*test\w*$/.test(url)) {
    throw new Error("Dedicated loopback test database required");
  }
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.NEXORIUM_PSQL_PATH || "psql",
      ["-XqAt", "-v", "ON_ERROR_STOP=1", url], { timeout: 15000 });
    let out = "";
    child.stdout.on("data", chunk => { out += chunk; });
    child.stderr.resume();
    child.stdin.on("error", reject);
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve(out.trim()) : reject(new Error("LOCAL_SQL_FAILED")));
    child.stdin.end(statement);
  });
}

export function literal(value: unknown) {
  if (value == null) return "null";
  if (Array.isArray(value)) {
    if (value.every((item) => typeof item === "string")) {
      return `ARRAY[${value.map((item) => "'" + item.replaceAll("'", "''") + "'").join(",")}]::text[]`;
    }
    return "'" + JSON.stringify(value).replaceAll("'", "''") + "'";
  }
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return "'" + text.replaceAll("'", "''") + "'";
}

const allowed = new Set(["claim_notification_outbox_batch", "begin_notification_email",
  "finish_notification_delivery", "notification_delivery_status", "enqueue_notification_deliveries",
  "list_notification_recipients_by_role", "list_course_enrolled_student_ids"]);

// Run the actual Supabase JS request builder. Replace only HTTP/PostgREST
// with a local psql subprocess per request, yielding independent connections.
export function localClient() {
  return createClient("http://127.0.0.1:1", "synthetic-test-only", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, init) => {
      const rpc = String(url).split("/").at(-1)!;
      if (!allowed.has(rpc)) throw new Error("Unexpected RPC");
      const args = Object.entries(JSON.parse(String(init?.body))).map(([k,v]) => {
        if (!/^p_[a-z_]+$/.test(k)) throw new Error("Unexpected argument");
        return k + " => " + literal(v);
      });
      const call = `public.${rpc}(${args.join(",")})`;
      const query = rpc === "claim_notification_outbox_batch"
        ? `select coalesce(json_agg(r),'[]') from ${call} r`
        : rpc === "list_notification_recipients_by_role" || rpc === "list_course_enrolled_student_ids"
          ? `select coalesce(json_agg(r.r),'[]') from ${call} r`
          : `select coalesce(to_json(${call}),'null')`;
      const body = await sql("set role service_role; " + query);
      return Response.json(JSON.parse(body));
    } },
  });
}

export function localRepository() {
  const client = localClient();
  return new SupabaseNotificationOutboxRepository(() => client);
}
