import { afterEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";
import {
  emitEventSafely,
  emitCertificateIssuedEvent,
  emitPaymentSettledEvent,
  emitStudentVerificationSubmittedEvent,
} from "@/modules/notifications/events";
import { enqueueNotificationDeliveries } from "@/modules/notifications/services/notification-enqueue.service";
import type { NotificationOutboxRepository } from "@/modules/notifications/services/notification-outbox.service";

describe("BUG-002 notification isolation and behavior regressions", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("isolates producer lookups and enqueue behind deterministic in-memory dependencies", async () => {
    const fetchSpy = vi.fn(async () => {
      throw new Error("OUTBOUND_FETCH_SHOULD_NOT_HAPPEN");
    });
    vi.stubGlobal("fetch", fetchSpy);

    const studentId = randomUUID();
    const courseId = randomUUID();
    const certificateId = randomUUID();
    const profileId = randomUUID();
    const reviewerId = randomUUID();
    const collegeId = randomUUID();

    const fixture = createNotificationTestDeps({
      profileName: "Aarav Sharma",
      courseTitle: "System Design",
      roleRecipientIds: [reviewerId],
    });

    const issued = await emitCertificateIssuedEvent(
      {
        certificateId,
        studentId,
        courseId,
        certificateNumber: "NX-2026-ABCD1234",
        verificationCode: "tok_abc123",
      },
      fixture.deps
    );

    expect(issued).toEqual({ inserted: 2, deduplicated: 0 });
    expect(fixture.getProfileName).toHaveBeenCalledWith(studentId);
    expect(fixture.getCourseTitle).toHaveBeenCalledWith(courseId);
    expect(fixture.enqueue).toHaveBeenCalledTimes(1);
    expect(fixture.captured[0]).toEqual({
      eventType: "certificate.issued",
      occurrenceId: certificateId,
      sourceId: certificateId,
      recipientIds: [studentId],
      channels: ["in_app", "email"],
      title: "Certificate issued: System Design",
      message:
        "Congratulations! Certificate NX-2026-ABCD1234 for System Design has been issued.",
      actionUrl: "/verify/tok_abc123",
      variables: {
        name: "Aarav Sharma",
        courseTitle: "System Design",
        certificateNumber: "NX-2026-ABCD1234",
      },
    });

    const submitted = await emitStudentVerificationSubmittedEvent(
      {
        studentProfileId: profileId,
        studentUserId: studentId,
        collegeId,
        resubmissionCount: 0,
        kind: "initial",
      },
      fixture.deps
    );

    expect(submitted).toEqual({ inserted: 1, deduplicated: 0 });
    expect(fixture.listRecipientsByRole).toHaveBeenCalledWith(
      ["super_admin", "platform_admin", "college_admin"],
      collegeId,
      100,
      0
    );
    expect(fixture.captured[1]).toMatchObject({
      eventType: "verification.submitted",
      occurrenceId: `${profileId}.s0`,
      sourceId: profileId,
      recipientIds: [reviewerId],
      channels: ["in_app"],
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("preserves payment notification recipients, IDs, channels, payload, and enqueue count", async () => {
    const studentId = randomUUID();
    const courseId = randomUUID();
    const fixture = createNotificationTestDeps({
      profileName: "Aarav Sharma",
      courseTitle: "System Design",
    });

    const result = await emitPaymentSettledEvent(
      {
        orderId: "order-1",
        transactionId: "tx-1",
        studentId,
        courseId,
        amountPaise: 199900,
      },
      fixture.deps
    );

    expect(result).toEqual({ inserted: 2, deduplicated: 0 });
    expect(fixture.enqueue).toHaveBeenCalledTimes(1);
    expect(fixture.captured).toEqual([
      {
        eventType: "payment.captured.settled",
        occurrenceId: "tx-1",
        sourceId: "order-1",
        recipientIds: [studentId],
        channels: ["in_app", "email"],
        title: "Payment confirmed: System Design",
        message:
          "Your payment of INR 1999.00 for System Design has been confirmed and settled.",
        actionUrl: "/dashboard/courses",
        variables: {
          name: "Aarav Sharma",
          courseTitle: "System Design",
          amountInr: "INR 1999.00",
        },
      },
    ]);
  });

  it("deduplicates recipients and channels before dispatch and preserves deduplicated counts", async () => {
    const recipientId = randomUUID();
    const fixture = createNotificationTestDeps({
      enqueueResult: { inserted: 0, deduplicated: 1 },
    });

    const result = await emitEventSafely(
      {
        eventType: "enrollment.activated",
        occurrenceId: "enr-1.free",
        sourceId: "enr-1",
        recipientIds: [recipientId, recipientId.toUpperCase()],
        channels: ["in_app", "in_app"],
        title: "Enrolled: System Design",
        message: "You are now enrolled in System Design.",
        actionUrl: "/dashboard/courses",
      },
      fixture.deps
    );

    expect(fixture.enqueue).toHaveBeenCalledTimes(1);
    expect(fixture.captured).toHaveLength(1);
    expect(fixture.captured[0]?.recipientIds).toEqual([recipientId]);
    expect(fixture.captured[0]?.channels).toEqual(["in_app"]);
    expect(result).toEqual({ inserted: 0, deduplicated: 1 });
  });

  it("logs NOTIFICATION_EVENT_ENQUEUE_FAILED and returns zero counts when enqueue rejects", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fixture = createNotificationTestDeps({
      enqueueError: new Error("OUTBOX_DOWN"),
    });

    const result = await emitEventSafely(
      {
        eventType: "assignment.submitted",
        occurrenceId: "sub-1.1",
        sourceId: "sub-1",
        recipientIds: [randomUUID(), randomUUID()],
        channels: ["in_app"],
        title: "Submission received: REST API",
        message: "A student submitted work for REST API.",
        actionUrl: "/dashboard/courses",
      },
      fixture.deps
    );

    expect(result).toEqual({ inserted: 0, deduplicated: 0 });
    expect(fixture.enqueue).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("[NOTIFICATION_EVENT_ENQUEUE_FAILED]", {
      eventType: "assignment.submitted",
      sourceId: "sub-1",
      occurrenceId: "sub-1.1",
      recipientCount: 2,
      error: "OUTBOX_DOWN",
    });
  });

  it("keeps schema validation and deterministic outbox entry generation at the real enqueue boundary", async () => {
    const studentId = randomUUID();
    const enqueue = vi.fn(async (entries: { length?: number }[]) => ({
      inserted: entries.length ?? 0,
      deduplicated: 0,
    }));
    const repo = { enqueue } as unknown as NotificationOutboxRepository;

    await expect(
      enqueueNotificationDeliveries(
        [
          {
            eventType: "enrollment.activated",
            occurrenceId: "enr-1.free",
            sourceId: "enr-1",
            recipientIds: ["student-1"],
            channels: ["in_app", "email"],
            title: "Enrolled: System Design",
            message: "You are now enrolled in System Design.",
            actionUrl: "/dashboard/courses",
            variables: { name: "Aarav Sharma", courseTitle: "System Design" },
          },
        ],
        repo
      )
    ).rejects.toThrow("INVALID_NOTIFICATION_EVENT");
    expect(enqueue).not.toHaveBeenCalled();

    const result = await enqueueNotificationDeliveries(
      [
        {
          eventType: "enrollment.activated",
          occurrenceId: "enr-1.free",
          sourceId: "enr-1",
          recipientIds: [studentId],
          channels: ["in_app", "email"],
          title: "Enrolled: System Design",
          message: "You are now enrolled in System Design.",
          actionUrl: "/dashboard/courses",
          variables: { name: "Aarav Sharma", courseTitle: "System Design" },
        },
      ],
      repo
    );

    expect(result).toEqual({ inserted: 2, deduplicated: 0 });
    expect(enqueue).toHaveBeenCalledTimes(1);
    const entries = enqueue.mock.calls[0]?.[0];
    expect(entries).toEqual([
      expect.objectContaining({
        eventType: "enrollment.activated",
        recipientUserId: studentId,
        deliveryChannel: "in_app",
        templateKey: "in_app",
        idempotencyKey: `enrollment.activated:enr-1.free:${studentId}:in_app`,
        payload: {
          occurrenceId: "enr-1.free",
          sourceId: "enr-1",
          actionUrl: "/dashboard/courses",
          notificationType: "enrollment",
          title: "Enrolled: System Design",
          message: "You are now enrolled in System Design.",
        },
      }),
      expect.objectContaining({
        eventType: "enrollment.activated",
        recipientUserId: studentId,
        deliveryChannel: "email",
        templateKey: "enrollment_confirmation",
        idempotencyKey: `enrollment.activated:enr-1.free:${studentId}:email`,
        payload: {
          occurrenceId: "enr-1.free",
          sourceId: "enr-1",
          actionUrl: "/dashboard/courses",
          variables: { name: "Aarav Sharma", courseTitle: "System Design" },
        },
      }),
    ]);
  });
});
