import { describe, expect, it, vi } from "vitest";
import {
  buildOutboxIdempotencyKey,
  computeRetryDelaySeconds,
  processOutboxBatch,
  type NotificationOutboxRepository,
  type OutboxRecord,
} from "@/modules/notifications/services/notification-outbox.service";
import type { EmailProvider } from "@/shared/lib/email/types";

function makeRecord(overrides: Partial<OutboxRecord> = {}): OutboxRecord {
  return {
    id: "out-1",
    eventType: "assignment.graded",
    recipientUserId: "stu-1",
    deliveryChannel: "email",
    templateKey: "assignment_graded",
    payload: {
      subject: "Assignment Graded",
      text: "You scored 90/100.",
      html: "<p>You scored 90/100.</p>",
    },
    idempotencyKey: "assignment.graded:sub-1:stu-1:email",
    deliveryStatus: "processing",
    attemptCount: 1,
    maxAttempts: 5,
    nextAttemptAt: "2026-12-26T10:00:00.000Z",
    lockedUntil: "2026-12-26T10:01:00.000Z",
    processingToken: "tok-1",
    processedAt: null,
    providerMessageId: null,
    lastErrorCode: null,
    ...overrides,
  };
}

function makeRepo(
  records: OutboxRecord[],
  overrides: Partial<NotificationOutboxRepository> = {}
): NotificationOutboxRepository {
  return {
    enqueue: async () => ({ inserted: 1, deduplicated: 0 }),
    claimBatch: async () => records,
    markStatus: vi.fn(async () => true),
    createInAppNotification: vi.fn(async () => {}),
    getRecipientEmail: async () => "student@test.nexorium.in",
    ...overrides,
  };
}

describe("BUG-032 notification outbox processor & retry policy", () => {
  it("computes bounded exponential retry backoff and stable idempotency keys", () => {
    expect(computeRetryDelaySeconds(1)).toBe(60);
    expect(computeRetryDelaySeconds(2)).toBe(300);
    expect(computeRetryDelaySeconds(3)).toBe(900);
    expect(computeRetryDelaySeconds(4)).toBe(3600);
    expect(computeRetryDelaySeconds(99)).toBe(3600);

    expect(
      buildOutboxIdempotencyKey("assignment.graded", "sub-1", "stu-1", "email")
    ).toBe("assignment.graded:sub-1:stu-1:email");
  });

  it("marks noop-local as skipped (never accepted or delivered)", async () => {
    const repo = makeRepo([makeRecord()]);
    const emailProvider: EmailProvider = {
      providerName: "resend",
      sendEmail: async () => ({ sent: false, provider: "noop-local", messageId: null }),
    };

    const res = await processOutboxBatch({ repo, emailProvider });
    expect(res).toEqual({ claimed: 1, accepted: 0, skipped: 1, retryScheduled: 0, failed: 0 });
    expect(repo.markStatus).toHaveBeenCalledWith("out-1", "tok-1", {
      status: "skipped",
      lastErrorCode: "PROVIDER_NOT_CONFIGURED",
    });
  });

  it("marks accepted with providerMessageId on mock provider success", async () => {
    const repo = makeRepo([makeRecord()]);
    const emailProvider: EmailProvider = {
      providerName: "mock",
      sendEmail: async () => ({ sent: true, provider: "mock", messageId: "msg_abc" }),
    };

    const res = await processOutboxBatch({ repo, emailProvider });
    expect(res.accepted).toBe(1);
    expect(repo.markStatus).toHaveBeenCalledWith("out-1", "tok-1", {
      status: "accepted",
      providerMessageId: "msg_abc",
    });
  });

  it("schedules retry on temporary failure and marks failed when retries are exhausted", async () => {
    const fixedNow = new Date("2026-12-26T10:00:00.000Z");
    const tempRepo = makeRepo([makeRecord({ attemptCount: 1, maxAttempts: 5 })]);
    const failingProvider: EmailProvider = {
      providerName: "mock",
      sendEmail: async () => ({ sent: false, provider: "mock", messageId: null }),
    };

    const r1 = await processOutboxBatch(
      { repo: tempRepo, emailProvider: failingProvider, now: () => fixedNow }
    );
    expect(r1.retryScheduled).toBe(1);
    expect(tempRepo.markStatus).toHaveBeenCalledWith("out-1", "tok-1", {
      status: "retry_scheduled",
      lastErrorCode: "PROVIDER_TEMP_FAILURE",
      nextAttemptAt: "2026-12-26T10:01:00.000Z",
    });

    const exhaustedRepo = makeRepo([makeRecord({ attemptCount: 5, maxAttempts: 5 })]);
    const r2 = await processOutboxBatch(
      { repo: exhaustedRepo, emailProvider: failingProvider, now: () => fixedNow }
    );
    expect(r2.failed).toBe(1);
    expect(exhaustedRepo.markStatus).toHaveBeenCalledWith("out-1", "tok-1", {
      status: "failed",
      lastErrorCode: "RETRY_EXHAUSTED",
    });
  });

  it("dispatches in_app notifications and marks accepted", async () => {
    const repo = makeRepo([
      makeRecord({
        deliveryChannel: "in_app",
        payload: {
          notificationType: "enrollment",
          title: "Enrolled",
          message: "Welcome to the course!",
          actionUrl: "/dashboard/courses",
        },
      }),
    ]);
    const emailProvider: EmailProvider = {
      providerName: "mock",
      sendEmail: vi.fn(),
    };

    const res = await processOutboxBatch({ repo, emailProvider });
    expect(res.accepted).toBe(1);
    expect(repo.createInAppNotification).toHaveBeenCalledTimes(1);
    expect(emailProvider.sendEmail).not.toHaveBeenCalled();
  });
});
