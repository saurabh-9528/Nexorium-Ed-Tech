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
 * EVT-018: Assignment published (currently coupled to assignment creation).
 * Notifies actively enrolled students in the course.
 */
export async function emitAssignmentPublishedEvent(
  input: {
    assignmentId: string;
    courseId: string;
    assignmentTitle: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  let studentIds: string[] = [];
  try {
    studentIds = await collectBoundedRecipients((limit, offset) =>
      resolved.listCourseEnrolledStudentIds(input.courseId, limit, offset)
    );
  } catch {
    return { inserted: 0, deduplicated: 0 };
  }
  if (studentIds.length === 0) return { inserted: 0, deduplicated: 0 };

  const title = safeLine(input.assignmentTitle, "New assignment");
  return emitEventSafely(
    {
      eventType: "assignment.published",
      occurrenceId: safeRef(input.assignmentId),
      sourceId: safeRef(input.assignmentId),
      recipientIds: studentIds,
      channels: ["in_app"],
      title: `New assignment: ${title}`,
      message: `A new assignment "${title}" has been posted. Open My Learning to review details and due date.`,
      actionUrl: "/dashboard/courses",
    },
    deps
  );
}

/**
 * EVT-019: Assignment submitted.
 * Notifies the responsible course instructor.
 */
export async function emitAssignmentSubmittedEvent(
  input: {
    submissionId: string;
    assignmentId: string;
    instructorId: string;
    assignmentTitle: string;
    submittedVersion: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const title = safeLine(input.assignmentTitle, "Assignment");
  return emitEventSafely(
    {
      eventType: "assignment.submitted",
      occurrenceId: safeRef(`${input.submissionId}.${input.submittedVersion}`),
      sourceId: safeRef(input.submissionId),
      recipientIds: [input.instructorId],
      channels: ["in_app"],
      title: `Submission received: ${title}`,
      message: `A student submitted work for "${title}". Review it in your instructor dashboard.`,
      actionUrl: "/dashboard/courses",
    },
    deps
  );
}

/**
 * EVT-020: Assignment graded.
 * Notifies submitting student via in-app + transactional email.
 */
export async function emitAssignmentGradedEvent(
  input: {
    submissionId: string;
    studentId: string;
    assignmentTitle: string;
    score: number;
    maxScore: number;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  const name = await safeLookupName(
    () => resolved.getProfileName(input.studentId),
    "Student"
  );
  const title = safeLine(input.assignmentTitle, "Assignment");
  const safeScore = Math.max(0, Math.min(input.score, input.maxScore));

  return emitEventSafely(
    {
      eventType: "assignment.graded",
      occurrenceId: safeRef(`${input.submissionId}.graded`),
      sourceId: safeRef(input.submissionId),
      recipientIds: [input.studentId],
      channels: ["in_app", "email"],
      title: `Assignment graded: ${title}`,
      message: `Your submission for "${title}" has been graded. View your score and feedback in My Learning.`,
      actionUrl: "/dashboard/courses",
      variables: {
        name,
        assignmentTitle: title,
        score: safeScore,
        maxScore: input.maxScore,
      },
    },
    deps
  );
}

/**
 * EVT-021: Assignment resubmission requested.
 * In-app notification directing student to dashboard feedback.
 */
export async function emitAssignmentResubmissionRequestedEvent(
  input: {
    submissionId: string;
    studentId: string;
    assignmentTitle: string;
    decisionVersion: string;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const title = safeLine(input.assignmentTitle, "Assignment");
  return emitEventSafely(
    {
      eventType: "assignment.resubmission_requested",
      occurrenceId: safeRef(`${input.submissionId}.resub.${input.decisionVersion}`),
      sourceId: safeRef(input.submissionId),
      recipientIds: [input.studentId],
      channels: ["in_app"],
      title: `Resubmission requested: ${title}`,
      message: `Your instructor requested a resubmission for "${title}". Review feedback in My Learning.`,
      actionUrl: "/dashboard/courses",
    },
    deps
  );
}
