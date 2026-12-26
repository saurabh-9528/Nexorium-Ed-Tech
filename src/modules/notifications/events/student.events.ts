import "server-only";
import {
  collectBoundedRecipients,
  emitEventSafely,
  resolveProducerDeps,
  safeLine,
  safeLookupName,
  safeRef,
  type BusinessEventProducerDeps,
  type NotificationEnqueueResult,
} from "./notification-producers";

/**
 * EVT-004: Student verification submitted (or resubmitted).
 * Notifies scoped verification reviewers without exposing private documents or ID numbers.
 */
export async function emitStudentVerificationSubmittedEvent(
  input: {
    studentProfileId: string;
    studentUserId: string;
    collegeId: string | null;
    resubmissionCount: number;
    kind: "initial" | "document" | "resubmission";
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  let reviewerIds: string[] = [];
  try {
    const roles = input.collegeId
      ? ["super_admin", "platform_admin", "college_admin"]
      : ["super_admin", "platform_admin"];
    reviewerIds = await collectBoundedRecipients((limit, offset) =>
      resolved.listRecipientsByRole(roles, input.collegeId, limit, offset)
    );
  } catch {
    return { inserted: 0, deduplicated: 0 };
  }

  const filtered = reviewerIds.filter(
    (id) => id !== input.studentUserId.trim().toLowerCase()
  );
  if (filtered.length === 0) return { inserted: 0, deduplicated: 0 };

  const occurrenceSuffix =
    input.kind === "resubmission"
      ? `r${input.resubmissionCount}`
      : input.kind === "document"
        ? `d${input.resubmissionCount}`
        : `s${input.resubmissionCount}`;

  return emitEventSafely(
    {
      eventType: "verification.submitted",
      occurrenceId: safeRef(`${input.studentProfileId}.${occurrenceSuffix}`),
      sourceId: safeRef(input.studentProfileId),
      recipientIds: filtered,
      channels: ["in_app"],
      title: "Student verification pending review",
      message: "A student verification request is ready for review in your verification queue.",
      actionUrl: "/dashboard/admin",
    },
    deps
  );
}

/**
 * EVT-005 (approved) / EVT-006 (rejected): Student verification decision.
 * Sends applicant-only update with student-safe explanation.
 */
export async function emitStudentVerificationDecisionEvent(
  input: {
    studentProfileId: string;
    studentUserId: string;
    decision: "verified" | "rejected";
    resubmissionCount: number;
    rejectionReason?: string | null;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  const name = await safeLookupName(
    () => resolved.getProfileName(input.studentUserId),
    "Student"
  );
  const approved = input.decision === "verified";
  const safeReason =
    !approved && input.rejectionReason
      ? safeLine(input.rejectionReason, "Please review your details and resubmit.")
      : undefined;

  return emitEventSafely(
    {
      eventType: approved ? "verification.approved" : "verification.rejected",
      occurrenceId: safeRef(
        `${input.studentProfileId}.v${input.resubmissionCount}.${input.decision}`
      ),
      sourceId: safeRef(input.studentProfileId),
      recipientIds: [input.studentUserId],
      channels: ["in_app", "email"],
      title: approved ? "Student verification approved" : "Student verification update",
      message: approved
        ? "Your student academic verification has been approved. You now have access to verified courses and opportunities."
        : safeReason
          ? `Your student verification could not be approved. Reason: ${safeReason}`
          : "Your student verification could not be approved. Please review your details and resubmit.",
      actionUrl: "/dashboard/onboarding",
      variables: safeReason ? { name, reason: safeReason } : { name },
    },
    deps
  );
}
