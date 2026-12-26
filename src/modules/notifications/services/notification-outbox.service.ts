import "server-only";
import { describeEvent, eventType, inApp, reference, renderEmail } from "./notification-content";
import type { EmailProvider } from "@/shared/lib/email/types";
import type { NotificationType } from "@/modules/notifications/types/notifications.types";

export type OutboxChannel = "in_app" | "email";
export type OutboxDeliveryStatus =
  | "pending"
  | "processing"
  | "accepted"
  | "skipped"
  | "retry_scheduled"
  | "failed";

export interface OutboxRecord {
  invalid?: boolean;
  id: string;
  eventType: string;
  recipientUserId: string;
  deliveryChannel: OutboxChannel;
  templateKey: string;
  payload: Record<string, unknown>;
  idempotencyKey: string;
  deliveryStatus: OutboxDeliveryStatus;
  attemptCount: number;
  maxAttempts: number;
  nextAttemptAt: string;
  lockedUntil: string | null;
  processingToken: string | null;
  processedAt: string | null;
  providerMessageId: string | null;
  lastErrorCode: string | null;
}

export interface NotificationOutboxRepository {
  enqueue(entries: {
    eventType: string;
    recipientUserId: string;
    deliveryChannel: OutboxChannel;
    templateKey: string;
    payload: Record<string, unknown>;
    idempotencyKey: string;
    nextAttemptAt?: string;
    maxAttempts?: number;
  }[]): Promise<{ inserted: number; deduplicated: number }>;
  claimBatch(batchSize: number, leaseSeconds: number): Promise<OutboxRecord[]>;
  markStatus(
    id: string,
    processingToken: string,
    update: {
      status: Exclude<OutboxDeliveryStatus, "pending" | "processing">;
      providerMessageId?: string | null;
      lastErrorCode?: string | null;
      nextAttemptAt?: string | null;
    }
  ): Promise<boolean>;
  createInAppNotification(input: {
    id: string;
    processingToken: string;
    recipientId: string;
    type: NotificationType;
    title: string;
    message: string;
    actionUrl?: string | null;
  }): Promise<boolean | void>;
  getRecipientEmail(userId: string, id: string, token: string): Promise<string | null>;
}

const RETRY_SCHEDULE_SECONDS = [60, 300, 900, 3600] as const;

export function computeRetryDelaySeconds(attemptCount: number): number {
  const idx = Math.max(0, Math.min(attemptCount - 1, RETRY_SCHEDULE_SECONDS.length - 1));
  return RETRY_SCHEDULE_SECONDS[idx] ?? 3600;
}

export function buildOutboxIdempotencyKey(
  eventType: string,
  occurrenceId: string,
  recipientUserId: string,
  channel: OutboxChannel
): string {
  return `${eventType}:${occurrenceId}:${recipientUserId}:${channel}`;
}

export interface ProcessOutboxResult {
  claimed: number;
  accepted: number;
  skipped: number;
  retryScheduled: number;
  failed: number;
}

export async function processOutboxBatch(
  deps: {
    repo: NotificationOutboxRepository;
    emailProvider: EmailProvider;
    now?: () => Date;
    signal?: AbortSignal;
  },
  options: { batchSize?: number; leaseSeconds?: number } = {}
): Promise<ProcessOutboxResult> {
  const now = deps.now ?? (() => new Date());
  const batch = options.batchSize ?? 20;
  const lease = options.leaseSeconds ?? 60;
  if (!Number.isInteger(batch) || batch < 1 || batch > 100 ||
      !Number.isInteger(lease) || lease < 5 || lease > 600) throw new Error("INVALID_WORKER_OPTIONS");
  const claimedRows = await deps.repo.claimBatch(batch, lease);

  const summary: ProcessOutboxResult = {
    claimed: claimedRows.length,
    accepted: 0,
    skipped: 0,
    retryScheduled: 0,
    failed: 0,
  };

  type Update = Parameters<NotificationOutboxRepository["markStatus"]>[2];
  async function processRow(row: OutboxRecord) {
    const token = row.processingToken;
    if (!token || deps.signal?.aborted) return;
    async function finish(update: Update) {
      if (!token || !await deps.repo.markStatus(row.id, token, update)) return;
      if (update.status === "retry_scheduled") summary.retryScheduled++;
      else summary[update.status]++;
    }
    const fail = (lastErrorCode: string) => finish({ status: "failed", lastErrorCode });
    const type = eventType.safeParse(row.eventType);
    if (row.invalid || !type.success) return fail("INVALID_JOB");
    const occurrence = row.payload.occurrenceId;
    if (occurrence !== undefined) {
      const metadata = describeEvent(type.data);
      if (typeof occurrence !== "string" || !reference.safeParse(occurrence).success ||
          !reference.safeParse(row.payload.sourceId).success ||
          row.idempotencyKey !== buildOutboxIdempotencyKey(type.data, occurrence, row.recipientUserId, row.deliveryChannel) ||
          (row.deliveryChannel === "in_app" &&
           (row.templateKey !== "in_app" || row.payload.notificationType !== metadata.notificationType))) {
        return fail("INVALID_JOB");
      }
    }
    if (row.deliveryChannel === "in_app") {
      const content = inApp.safeParse(row.payload);
      if (!content.success) return fail("INVALID_JOB");
      const { title, message, actionUrl, notificationType } = content.data;
      const committed = await deps.repo.createInAppNotification({
        id: row.id, processingToken: token, recipientId: row.recipientUserId,
        type: notificationType, title, message, actionUrl,
      });
      if (committed === true) summary.accepted++;
      else if (committed === undefined) await finish({ status: "accepted" }); // Legacy adapter
      return;
    }
    let content;
    try {
      content = renderEmail(row.eventType, row.templateKey, row.payload);
    } catch {
      return fail("INVALID_JOB");
    }
    // This RPC commits DISPATCH_STARTED before the provider call.
    const email = await deps.repo.getRecipientEmail(row.recipientUserId, row.id, token);
    if (!email) return finish({ status: "skipped", lastErrorCode: "RECIPIENT_EMAIL_MISSING" });
    let result;
    try {
      deps.signal?.throwIfAborted();
      result = await deps.emailProvider.sendEmail({
        ...content, to: email, idempotencyKey: row.id, signal: deps.signal,
      });
    } catch {
      return fail("OUTCOME_UNKNOWN");
    }
    if (result.provider === "noop-local") return finish({ status: "skipped", lastErrorCode: "PROVIDER_NOT_CONFIGURED" });
    if (result.sent) return finish({ status: "accepted", providerMessageId: result.messageId });
    if (result.failure === "unknown") return fail("OUTCOME_UNKNOWN");
    if (result.failure === "permanent") return fail("PROVIDER_REJECTED");
    if (row.attemptCount >= row.maxAttempts) return fail("RETRY_EXHAUSTED");
    const delay = Math.max(computeRetryDelaySeconds(row.attemptCount), result.retryAfterSeconds ?? 0);
    return finish({ status: "retry_scheduled", lastErrorCode: "PROVIDER_TEMP_FAILURE",
      nextAttemptAt: new Date(now().getTime() + delay * 1000).toISOString() });
  }

  // Unconfirmed writes are excluded from counts. Never turn a persistence
  // exception into a fresh send. Recovery is owned by the lease RPC.
  for (let i = 0; i < claimedRows.length && !deps.signal?.aborted; i += 5) {
    const outcomes = await Promise.allSettled(claimedRows.slice(i, i + 5).map(processRow));
    if (outcomes.some(r => r.status === "rejected")) {
      console.warn("[NOTIFICATION_WORKER] Unconfirmed database operation");
    }
  }
  return summary;
}
