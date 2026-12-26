import "server-only";
import { z } from "zod";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type { NotificationOutboxRepository, OutboxRecord } from "../services/notification-outbox.service";

const uuid = z.string().uuid();
const timestamp = z.string().datetime({ offset: true });
const identity = z.object({ id: uuid, processing_token: uuid, delivery_status: z.literal("processing") });
const claimed = identity.extend({
  event_type: z.string().trim().min(1).max(128), recipient_user_id: uuid,
  delivery_channel: z.enum(["in_app", "email"]), template_key: z.string().trim().min(1).max(128),
  payload: z.record(z.string(), z.unknown()), idempotency_key: z.string().min(1).max(512),
  attempt_count: z.number().int().min(1).max(5), max_attempts: z.number().int().positive(),
  next_attempt_at: timestamp, locked_until: timestamp, processed_at: z.null(),
  provider_message_id: z.string().nullable(), last_error_code: z.string().nullable(),
}).refine(r => r.attempt_count <= r.max_attempts);

type Repo = NotificationOutboxRepository;
export class SupabaseNotificationOutboxRepository implements Repo {
  constructor(private readonly client = getSupabaseAdminClient,
    private readonly signal?: AbortSignal) {}

  private async rpc(name: string, args: Record<string, unknown>): Promise<unknown> {
    const timeout = AbortSignal.timeout(5000);
    const signal = this.signal ? AbortSignal.any([this.signal, timeout]) : timeout;
    try {
      const { data, error } = await this.client().rpc(name, args).abortSignal(signal);
      if (!error) return data;
    } catch {
      // Do not propagate raw transport errors or database details.
    }
    throw new Error("OUTBOX_DATABASE_FAILURE");
  }

  async enqueue(entries: Parameters<Repo["enqueue"]>[0]) {
    if (!entries.length || entries.length > 100) throw new Error("INVALID_BATCH");
    const count = await this.rpc("enqueue_notification_deliveries", {
      p_entries: entries.map(e => ({
        event_type: e.eventType, recipient_user_id: e.recipientUserId,
        delivery_channel: e.deliveryChannel, template_key: e.templateKey, payload: e.payload,
        idempotency_key: e.idempotencyKey, max_attempts: e.maxAttempts, next_attempt_at: e.nextAttemptAt,
      })),
    });
    const inserted = z.number().int().min(0).max(entries.length).parse(count);
    return { inserted, deduplicated: entries.length - inserted };
  }

  async findByIdentity(key: string) {
    return z.object({ id: uuid, attempts: z.number().int().nonnegative(),
      status: z.enum(["pending","processing","accepted","failed","skipped","retry_scheduled"]),
    }).nullable().parse(await this.rpc("notification_delivery_status", { p_key: key }));
  }

  async claimBatch(batchSize: number, leaseSeconds: number): Promise<OutboxRecord[]> {
    const raw = await this.rpc("claim_notification_outbox_batch", {
      p_batch_size: z.number().int().min(1).max(100).parse(batchSize),
      p_lease_seconds: z.number().int().min(5).max(600).parse(leaseSeconds),
    });
    const rows = z.array(z.unknown()).max(batchSize).parse(raw);
    const seen = new Set<string>();
    const records: OutboxRecord[] = [];
    for (const item of rows) {
      const owner = identity.safeParse(item);
      if (!owner.success || seen.has(owner.data.id)) throw new Error("INVALID_CLAIM_OWNER");
      seen.add(owner.data.id);
      const result = claimed.safeParse(item);
      if (!result.success) {
        records.push({ ...invalidRecord, id: owner.data.id, processingToken: owner.data.processing_token });
        continue;
      }
      const r = result.data;
      records.push({
        id: r.id, eventType: r.event_type, recipientUserId: r.recipient_user_id,
        deliveryChannel: r.delivery_channel, templateKey: r.template_key, payload: r.payload,
        idempotencyKey: r.idempotency_key, deliveryStatus: r.delivery_status,
        attemptCount: r.attempt_count, maxAttempts: Math.min(5, r.max_attempts),
        nextAttemptAt: r.next_attempt_at, lockedUntil: r.locked_until, processingToken: r.processing_token,
        processedAt: r.processed_at, providerMessageId: r.provider_message_id, lastErrorCode: r.last_error_code,
      });
    }
    return records;
  }

  async markStatus(id: string, token: string, update: Parameters<Repo["markStatus"]>[2]) {
    return z.boolean().parse(await this.rpc("finish_notification_delivery", {
      p_id: id, p_token: token, p_status: update.status, p_code: update.lastErrorCode ?? null,
      p_message_id: update.providerMessageId ?? null, p_next: update.nextAttemptAt ?? null,
    }));
  }

  async createInAppNotification(input: Parameters<Repo["createInAppNotification"]>[0]) {
    // PostgreSQL inserts only the locked row's original content and owner.
    return this.markStatus(input.id, input.processingToken, { status: "accepted" });
  }

  async getRecipientEmail(_userId: string, id: string, token: string) {
    return z.string().nullable().parse(await this.rpc("begin_notification_email", {
      p_id: id, p_token: token,
    }));
  }
}

// Preserve only the validated ownership tuple so malformed stored payloads
// can be failed individually, without dispatching or blocking the rest.
const invalidRecord: Omit<OutboxRecord, "id" | "processingToken"> = {
  invalid: true, eventType: "", recipientUserId: "", deliveryChannel: "in_app", templateKey: "",
  payload: {}, idempotencyKey: "", deliveryStatus: "processing", attemptCount: 1, maxAttempts: 1,
  nextAttemptAt: "", lockedUntil: null, processedAt: null, providerMessageId: null, lastErrorCode: null,
};
