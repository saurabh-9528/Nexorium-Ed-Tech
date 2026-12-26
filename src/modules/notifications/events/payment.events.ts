import "server-only";
import {
  collectBoundedRecipients,
  emitEventSafely,
  formatInrFromPaise,
  resolveProducerDeps,
  safeLookupName,
  safeRef,
  type BusinessEventProducerDeps,
  type NotificationEnqueueResult,
} from "./notification-producers";

/**
 * EVT-015: Payment successfully settled via authoritative webhook RPC.
 * Never invoked from order creation or client checkout verify callback.
 */
export async function emitPaymentSettledEvent(
  input: {
    orderId: string;
    transactionId: string | null;
    studentId: string;
    courseId: string;
    amountPaise: number;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  const [name, courseTitle] = await Promise.all([
    safeLookupName(() => resolved.getProfileName(input.studentId), "Learner"),
    safeLookupName(() => resolved.getCourseTitle(input.courseId), "your course"),
  ]);
  const amountInr = formatInrFromPaise(input.amountPaise);
  const occurrence = input.transactionId ?? input.orderId;

  return emitEventSafely(
    {
      eventType: "payment.captured.settled",
      occurrenceId: safeRef(occurrence),
      sourceId: safeRef(input.orderId),
      recipientIds: [input.studentId],
      channels: ["in_app", "email"],
      title: `Payment confirmed: ${courseTitle}`,
      message: `Your payment of ${amountInr} for ${courseTitle} has been confirmed and settled.`,
      actionUrl: "/dashboard/courses",
      variables: { name, courseTitle, amountInr },
    },
    deps
  );
}

/**
 * EVT-016: Confirmed payment failure (only when order is in failed state).
 * Never emits misleading failure notice on already-paid/refunded/expired orders.
 */
export async function emitPaymentFailedEvent(
  input: {
    orderId: string;
    transactionId: string | null;
    studentId: string;
    courseId: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  const courseTitle = await safeLookupName(
    () => resolved.getCourseTitle(input.courseId),
    "your course"
  );
  const occurrence = input.transactionId ?? `${input.orderId}.failed`;

  return emitEventSafely(
    {
      eventType: "payment.failed",
      occurrenceId: safeRef(occurrence),
      sourceId: safeRef(input.orderId),
      recipientIds: [input.studentId],
      channels: ["in_app"],
      title: `Payment failed: ${courseTitle}`,
      message: `Your recent payment attempt for ${courseTitle} did not succeed. You can retry from the course page.`,
      actionUrl: "/dashboard/courses",
    },
    deps
  );
}

/**
 * EVT-017: Payment reconciliation required.
 * Sent strictly to authorized platform operational staff, never to the student.
 */
export async function emitPaymentReconciliationRequiredEvent(
  input: {
    orderId: string;
    transactionId: string | null;
    reason: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  let staffIds: string[] = [];
  try {
    staffIds = await collectBoundedRecipients((limit, offset) =>
      resolved.listRecipientsByRole(["super_admin", "platform_admin"], null, limit, offset)
    );
  } catch {
    return { inserted: 0, deduplicated: 0 };
  }
  if (staffIds.length === 0) return { inserted: 0, deduplicated: 0 };

  const occurrence = input.transactionId ?? `${input.orderId}.reconciliation`;
  return emitEventSafely(
    {
      eventType: "payment.reconciliation_required",
      occurrenceId: safeRef(occurrence),
      sourceId: safeRef(input.orderId),
      recipientIds: staffIds,
      channels: ["in_app"],
      title: "Payment reconciliation required",
      message: `Order ${safeRef(input.orderId)} recorded a payment event requiring manual review (${input.reason}).`,
      actionUrl: "/dashboard/admin",
    },
    deps
  );
}
