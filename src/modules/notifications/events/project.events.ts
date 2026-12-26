import "server-only";
import {
  emitEventSafely,
  resolveProducerDeps,
  safeLine,
  safeRef,
  type BusinessEventProducerDeps,
  type NotificationEnqueueResult,
} from "./notification-producers";

/**
 * EVT-031: Team membership joined (join-only; removal/leave not yet supported).
 */
export async function emitProjectMemberJoinedEvent(
  input: {
    memberRowId: string;
    projectId: string;
    projectTitle: string;
    studentId: string;
    mentorId: string | null;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const title = safeLine(input.projectTitle, "Project");
  const recipients = input.mentorId
    ? [input.studentId, input.mentorId]
    : [input.studentId];

  return emitEventSafely(
    {
      eventType: "project.member.joined",
      occurrenceId: safeRef(input.memberRowId),
      sourceId: safeRef(input.projectId),
      recipientIds: recipients,
      channels: ["in_app"],
      title: `Project team update: ${title}`,
      message: `A student joined the team for "${title}".`,
      actionUrl: "/dashboard/projects",
    },
    deps
  );
}

/**
 * EVT-032: Project milestone created.
 * Notifies current project team members.
 */
export async function emitProjectMilestoneCreatedEvent(
  input: {
    milestoneId: string;
    projectId: string;
    milestoneTitle: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  let memberIds: string[] = [];
  try {
    memberIds = await resolved.listProjectMemberIds(input.projectId);
  } catch {
    return { inserted: 0, deduplicated: 0 };
  }
  if (memberIds.length === 0) return { inserted: 0, deduplicated: 0 };

  const title = safeLine(input.milestoneTitle, "New milestone");
  return emitEventSafely(
    {
      eventType: "project.milestone.created",
      occurrenceId: safeRef(input.milestoneId),
      sourceId: safeRef(input.projectId),
      recipientIds: memberIds,
      channels: ["in_app"],
      title: `New milestone: ${title}`,
      message: `A new milestone "${title}" has been added to your project.`,
      actionUrl: "/dashboard/projects",
    },
    deps
  );
}

/**
 * EVT-033: Project milestone submission received.
 * Notifies the assigned project mentor (or creator if distinct and mentor unassigned).
 */
export async function emitProjectMilestoneSubmittedEvent(
  input: {
    milestoneId: string;
    projectId: string;
    milestoneTitle: string;
    recipientReviewerId: string | null;
    submittedVersion: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  if (!input.recipientReviewerId) {
    return { inserted: 0, deduplicated: 0 };
  }
  const title = safeLine(input.milestoneTitle, "Project milestone");
  return emitEventSafely(
    {
      eventType: "project.milestone.submitted",
      occurrenceId: safeRef(`${input.milestoneId}.${input.submittedVersion}`),
      sourceId: safeRef(input.milestoneId),
      recipientIds: [input.recipientReviewerId],
      channels: ["in_app"],
      title: `Milestone submitted: ${title}`,
      message: `Work has been submitted for milestone "${title}".`,
      actionUrl: "/dashboard/projects",
    },
    deps
  );
}

/**
 * EVT-034: Project feedback available (milestone reviewed).
 * Notifies current project team members.
 */
export async function emitProjectMilestoneReviewedEvent(
  input: {
    milestoneId: string;
    projectId: string;
    milestoneTitle: string;
    decision: "approved" | "changes_requested";
    reviewVersion: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  let memberIds: string[] = [];
  try {
    memberIds = await resolved.listProjectMemberIds(input.projectId);
  } catch {
    return { inserted: 0, deduplicated: 0 };
  }
  if (memberIds.length === 0) return { inserted: 0, deduplicated: 0 };

  const title = safeLine(input.milestoneTitle, "Project milestone");
  const statusText = input.decision === "approved" ? "approved" : "changes requested";
  return emitEventSafely(
    {
      eventType: "project.milestone.reviewed",
      occurrenceId: safeRef(`${input.milestoneId}.${input.decision}.${input.reviewVersion}`),
      sourceId: safeRef(input.milestoneId),
      recipientIds: memberIds,
      channels: ["in_app"],
      title: `Milestone feedback: ${title}`,
      message: `Your milestone "${title}" has been reviewed (${statusText}). Open Projects to view feedback.`,
      actionUrl: "/dashboard/projects",
    },
    deps
  );
}
