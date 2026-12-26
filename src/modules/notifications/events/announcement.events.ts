import "server-only";
import {
  collectBoundedRecipients,
  emitEventSafely,
  safeLine,
  safeRef,
  type BusinessEventProducerDeps,
  resolveProducerDeps,
} from "./notification-producers";

export async function emitCourseAnnouncementEvent(
  input: {
    postId: string;
    courseId: string;
    authorId: string;
    title: string;
    message: string;
    actionUrl?: string | null;
  },
  deps?: BusinessEventProducerDeps
) {
  const resolved = resolveProducerDeps(deps);
  const enrolled = await collectBoundedRecipients((limit, offset) =>
    resolved.listCourseEnrolledStudentIds(input.courseId, limit, offset)
  );
  const recipientIds = enrolled.filter(
    (id) => id !== input.authorId.trim().toLowerCase()
  );
  if (recipientIds.length === 0) {
    return { inserted: 0, deduplicated: 0 };
  }

  return emitEventSafely(
    {
      eventType: "announcement.course",
      occurrenceId: safeRef(input.postId),
      sourceId: safeRef(input.courseId),
      recipientIds,
      channels: ["in_app"],
      title: safeLine(input.title, "Course Announcement"),
      message: safeLine(input.message, "Your instructor posted a course announcement."),
      actionUrl: input.actionUrl ?? "/dashboard/community",
    },
    deps
  );
}

export async function emitAnnouncementBroadcastEvent(
  input: {
    announcementId: string;
    recipientIds: string[];
    title: string;
    message: string;
    actionUrl?: string | null;
  },
  deps?: BusinessEventProducerDeps
) {
  if (input.recipientIds.length === 0) {
    return { inserted: 0, deduplicated: 0 };
  }
  return emitEventSafely(
    {
      eventType: "announcement.broadcast",
      occurrenceId: safeRef(input.announcementId),
      sourceId: safeRef(input.announcementId),
      recipientIds: input.recipientIds,
      channels: ["in_app"],
      title: safeLine(input.title, "Platform Announcement"),
      message: safeLine(input.message, "A new Nexorium announcement has been posted."),
      actionUrl: input.actionUrl ?? "/dashboard/notifications",
    },
    deps
  );
}

export async function emitAnnouncementTargetedEvent(
  input: {
    announcementId: string;
    collegeId: string;
    recipientIds: string[];
    title: string;
    message: string;
    actionUrl?: string | null;
  },
  deps?: BusinessEventProducerDeps
) {
  if (input.recipientIds.length === 0) {
    return { inserted: 0, deduplicated: 0 };
  }
  return emitEventSafely(
    {
      eventType: "announcement.targeted",
      occurrenceId: safeRef(`${input.announcementId}.${input.collegeId}`),
      sourceId: safeRef(input.collegeId),
      recipientIds: input.recipientIds,
      channels: ["in_app"],
      title: safeLine(input.title, "College Announcement"),
      message: safeLine(input.message, "A new announcement is available for your college."),
      actionUrl: input.actionUrl ?? "/dashboard/notifications",
    },
    deps
  );
}
