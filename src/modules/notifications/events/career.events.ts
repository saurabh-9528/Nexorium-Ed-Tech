import "server-only";
import {
  emitEventSafely,
  resolveProducerDeps,
  safeLine,
  safeLookupName,
  safeRef,
  type BusinessEventProducerDeps,
  type NotificationEnqueueResult,
} from "./notification-producers";

/**
 * EVT-024 (internship) / EVT-028 (placement): Application submitted.
 * Notifies both the opportunity reviewer (partner) and confirms receipt to the applicant.
 */
export async function emitApplicationSubmittedEvent(
  input: {
    applicationId: string;
    opportunityId: string;
    opportunityType: "internship" | "placement";
    opportunityTitle: string;
    partnerId: string;
    studentId: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const eventType =
    input.opportunityType === "placement"
      ? "placement.application.submitted"
      : "internship.application.submitted";
  const title = safeLine(input.opportunityTitle, "Opportunity");
  const actionUrl =
    input.opportunityType === "placement"
      ? "/dashboard/placements"
      : "/dashboard/internships";

  const recipientIds =
    input.partnerId.trim().toLowerCase() === input.studentId.trim().toLowerCase()
      ? [input.studentId]
      : [input.partnerId, input.studentId];

  return emitEventSafely(
    {
      eventType,
      occurrenceId: safeRef(input.applicationId),
      sourceId: safeRef(input.applicationId),
      recipientIds,
      channels: ["in_app"],
      title: `Application submitted: ${title}`,
      message: `An application for "${title}" has been received.`,
      actionUrl,
    },
    deps
  );
}

/**
 * EVT-025 (shortlisted), EVT-026 (rejected), EVT-029 (placement status changed),
 * and other authorized internship/placement transitions.
 * Does NOT expose private recruiter notes or treat offered as selected (EVT-027).
 */
export async function emitApplicationStatusChangedEvent(
  input: {
    applicationId: string;
    opportunityType: "internship" | "placement";
    opportunityTitle: string;
    studentId: string;
    fromStatus: string;
    toStatus: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  if (input.fromStatus === input.toStatus) {
    return { inserted: 0, deduplicated: 0 };
  }

  const resolved = resolveProducerDeps(deps);
  const name = await safeLookupName(
    () => resolved.getProfileName(input.studentId),
    "Candidate"
  );
  const title = safeLine(input.opportunityTitle, "Opportunity");
  const statusLabel = safeLine(input.toStatus.replaceAll("_", " "), input.toStatus);
  const eventType =
    input.opportunityType === "placement"
      ? "placement.application.status_changed"
      : "internship.application.status_changed";
  const actionUrl =
    input.opportunityType === "placement"
      ? "/dashboard/placements"
      : "/dashboard/internships";

  return emitEventSafely(
    {
      eventType,
      occurrenceId: safeRef(
        `${input.applicationId}.${input.fromStatus}.to.${input.toStatus}`
      ),
      sourceId: safeRef(input.applicationId),
      recipientIds: [input.studentId],
      channels: ["in_app", "email"],
      title: `Application update: ${title}`,
      message: `Your application status for "${title}" is now: ${statusLabel}.`,
      actionUrl,
      variables: { name, opportunityTitle: title, status: statusLabel },
    },
    deps
  );
}
