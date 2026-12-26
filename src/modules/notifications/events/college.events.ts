import "server-only";
import {
  collectBoundedRecipients,
  emitEventSafely,
  resolveProducerDeps,
  safeLine,
  safeRef,
  type BusinessEventProducerDeps,
  type NotificationEnqueueResult,
} from "./notification-producers";

/**
 * EVT-008: Unlisted college addition request submitted.
 * Notifies authorized platform reviewers.
 */
export async function emitCollegeRequestSubmittedEvent(
  input: {
    requestId: string;
    requesterUserId: string;
    proposedName: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  let reviewerIds: string[] = [];
  try {
    reviewerIds = await collectBoundedRecipients((limit, offset) =>
      resolved.listRecipientsByRole(["super_admin", "platform_admin"], null, limit, offset)
    );
  } catch {
    return { inserted: 0, deduplicated: 0 };
  }

  const filtered = reviewerIds.filter(
    (id) => id !== input.requesterUserId.trim().toLowerCase()
  );
  if (filtered.length === 0) return { inserted: 0, deduplicated: 0 };

  const collegeName = safeLine(input.proposedName, "New college");
  return emitEventSafely(
    {
      eventType: "college.request.submitted",
      occurrenceId: safeRef(input.requestId),
      sourceId: safeRef(input.requestId),
      recipientIds: filtered,
      channels: ["in_app"],
      title: "Unlisted college request submitted",
      message: `A student requested addition of "${collegeName}" to the college directory.`,
      actionUrl: "/dashboard/admin",
    },
    deps
  );
}

/**
 * EVT-009 (approved) / EVT-010 (rejected): College request review decision.
 * In-app only until dedicated email template is approved in P2-T07-F1-C3.
 */
export async function emitCollegeRequestDecisionEvent(
  input: {
    requestId: string;
    requesterUserId: string;
    proposedName: string;
    decision: "approved" | "rejected";
    rejectionReason?: string | null;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const collegeName = safeLine(input.proposedName, "your requested college");
  const approved = input.decision === "approved";
  const reason =
    !approved && input.rejectionReason
      ? ` Reason: ${safeLine(input.rejectionReason, "Unable to verify details.")}`
      : "";

  return emitEventSafely(
    {
      eventType: approved ? "college.request.approved" : "college.request.rejected",
      occurrenceId: safeRef(`${input.requestId}.${input.decision}`),
      sourceId: safeRef(input.requestId),
      recipientIds: [input.requesterUserId],
      channels: ["in_app"],
      title: approved ? "College request approved" : "College request update",
      message: approved
        ? `Your request to add "${collegeName}" has been approved. Continue onboarding from your dashboard.`
        : `Your request to add "${collegeName}" was rejected.${reason}`,
      actionUrl: "/dashboard/onboarding",
    },
    deps
  );
}
