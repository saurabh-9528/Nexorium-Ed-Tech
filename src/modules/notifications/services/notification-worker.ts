import "server-only";
import { timingSafeEqual } from "node:crypto";
import { getEmailProvider } from "@/shared/lib/email/resend.adapter";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import { SupabaseNotificationOutboxRepository } from "../repositories/notification-outbox.repository";
import { processOutboxBatch } from "./notification-outbox.service";

export async function runNotificationWorker() {
  const signal = AbortSignal.timeout(25_000);
  try {
    const admin = getSupabaseAdminClient();
    await admin.rpc("reconcile_missing_notification_intents", {
      p_lookback_hours: 24,
      p_limit: 50,
    });
  } catch (err) {
    // Non-fatal: reconciliation recovery must never block draining existing outbox rows.
    console.warn("[NOTIFICATION_RECONCILIATION_SKIPPED]", {
      error: err instanceof Error ? err.message : "unknown",
    });
  }
  return processOutboxBatch({
    repo: new SupabaseNotificationOutboxRepository(undefined, signal),
    emailProvider: getEmailProvider(), signal,
  }, { batchSize: 5, leaseSeconds: 60 });
}

export async function invokeWorker(request: Request, run = runNotificationWorker, secret = process.env.CRON_SECRET) {
  const respond = (status: number, data: object = {}) =>
    Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
  if (!secret || !/^\S{16,256}$/.test(secret)) return respond(503);
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return respond(401);
  try {
    const { claimed, accepted, skipped, retryScheduled, failed } = await run();
    const processed = accepted + skipped + retryScheduled + failed;
    return respond(processed === claimed ? 200 : 503,
      { claimed, processed, accepted, skipped, retryScheduled, failed });
  } catch {
    return respond(503);
  }
}
