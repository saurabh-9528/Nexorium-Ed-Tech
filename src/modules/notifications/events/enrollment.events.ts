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
 * EVT-011 (free enrollment) / EVT-012 (paid enrollment activated).
 */
export async function emitEnrollmentActivatedEvent(
  input: {
    enrollmentId: string;
    studentId: string;
    courseId: string;
    occurrenceSuffix: "free" | "paid";
    courseTitle?: string | null;
  },
  deps?: BusinessEventProducerDeps
): Promise<NotificationEnqueueResult> {
  const resolved = resolveProducerDeps(deps);
  const [name, courseTitle] = await Promise.all([
    safeLookupName(() => resolved.getProfileName(input.studentId), "Learner"),
    input.courseTitle
      ? Promise.resolve(safeLine(input.courseTitle, "your course"))
      : safeLookupName(() => resolved.getCourseTitle(input.courseId), "your course"),
  ]);

  return emitEventSafely(
    {
      eventType: "enrollment.activated",
      occurrenceId: safeRef(`${input.enrollmentId}.${input.occurrenceSuffix}`),
      sourceId: safeRef(input.enrollmentId),
      recipientIds: [input.studentId],
      channels: ["in_app", "email"],
      title: `Enrolled: ${courseTitle}`,
      message: `You are now enrolled in ${courseTitle}. Open My Learning to start immediately.`,
      actionUrl: "/dashboard/courses",
      variables: { name, courseTitle },
    },
    deps
  );
}

/**
 * EVT-013: Relevant course published transition.
 * Notifies actively enrolled students for that course only (no global blast).
 */
export async function emitCoursePublishedEvent(
  input: {
    courseId: string;
    courseTitle: string;
    publishVersion?: string;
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

  const title = safeLine(input.courseTitle, "Course");
  const suffix = input.publishVersion ? safeRef(input.publishVersion) : "published";
  return emitEventSafely(
    {
      eventType: "course.published",
      occurrenceId: safeRef(`${input.courseId}.${suffix}`),
      sourceId: safeRef(input.courseId),
      recipientIds: studentIds,
      channels: ["in_app"],
      title: `Course published: ${title}`,
      message: `${title} is now published and ready in your learning dashboard.`,
      actionUrl: "/dashboard/courses",
    },
    deps
  );
}
