import { vi, type Mock } from "vitest";
import type { NotificationEvent } from "@/modules/notifications/services/notification-content";
import type {
  BusinessEventProducerDeps,
  NotificationEnqueueResult,
} from "@/modules/notifications/events/notification-producers";

export type NotificationEnqueueFn = (
  events: NotificationEvent[]
) => Promise<NotificationEnqueueResult>;
type ListRecipientsByRoleFn = NonNullable<
  BusinessEventProducerDeps["listRecipientsByRole"]
>;
type ListCourseEnrolledStudentIdsFn = NonNullable<
  BusinessEventProducerDeps["listCourseEnrolledStudentIds"]
>;
type GetProfileNameFn = NonNullable<BusinessEventProducerDeps["getProfileName"]>;
type GetCourseTitleFn = NonNullable<BusinessEventProducerDeps["getCourseTitle"]>;
type GetOpportunityTitleFn = NonNullable<
  BusinessEventProducerDeps["getOpportunityTitle"]
>;
type ListProjectMemberIdsFn = NonNullable<
  BusinessEventProducerDeps["listProjectMemberIds"]
>;

export interface NotificationTestDepsOptions {
  profileName?: string | null;
  courseTitle?: string | null;
  opportunityTitle?: string | null;
  roleRecipientIds?: readonly string[];
  courseStudentIds?: readonly string[];
  projectMemberIds?: readonly string[];
  enqueue?: NotificationEnqueueFn;
  enqueueResult?: NotificationEnqueueResult;
  enqueueError?: unknown;
}

export interface NotificationTestDeps {
  deps: {
    enqueue: NotificationEnqueueFn;
    listRecipientsByRole: ListRecipientsByRoleFn;
    listCourseEnrolledStudentIds: ListCourseEnrolledStudentIdsFn;
    getProfileName: GetProfileNameFn;
    getCourseTitle: GetCourseTitleFn;
    getOpportunityTitle: GetOpportunityTitleFn;
    listProjectMemberIds: ListProjectMemberIdsFn;
  };
  captured: NotificationEvent[];
  enqueue: Mock<NotificationEnqueueFn>;
  listRecipientsByRole: Mock<ListRecipientsByRoleFn>;
  listCourseEnrolledStudentIds: Mock<ListCourseEnrolledStudentIdsFn>;
  getProfileName: Mock<GetProfileNameFn>;
  getCourseTitle: Mock<GetCourseTitleFn>;
  getOpportunityTitle: Mock<GetOpportunityTitleFn>;
  listProjectMemberIds: Mock<ListProjectMemberIdsFn>;
}

/**
 * Deterministic notification producer dependencies for unit tests.
 *
 * Every lookup defaults to a fake resolved value and `enqueue` records events
 * in memory without touching Supabase, email, payment, or any other network
 * provider. Tests can override individual lookups or the enqueue result.
 */
export function createNotificationTestDeps(
  options: NotificationTestDepsOptions = {}
): NotificationTestDeps {
  const captured: NotificationEvent[] = [];

  const enqueue: Mock<NotificationEnqueueFn> = vi.fn(async (events) => {
    captured.push(...events);
    if (options.enqueueError !== undefined) {
      throw options.enqueueError;
    }
    if (options.enqueue) {
      return options.enqueue(events);
    }
    if (options.enqueueResult) {
      return { ...options.enqueueResult };
    }
    const inserted = events.reduce((sum, event) => {
      const recipients = new Set(
        event.recipientIds
          .map((id) => id.trim().toLowerCase())
          .filter(Boolean)
      );
      const channels = new Set(event.channels);
      return sum + recipients.size * channels.size;
    }, 0);
    return { inserted, deduplicated: 0 };
  });

  const listRecipientsByRole: Mock<ListRecipientsByRoleFn> = vi.fn(
    async (roles, collegeId, limit, offset) => {
      void roles;
      void collegeId;
      void limit;
      void offset;
      return [...(options.roleRecipientIds ?? [])];
    }
  );

  const listCourseEnrolledStudentIds: Mock<ListCourseEnrolledStudentIdsFn> =
    vi.fn(async (courseId, limit, offset) => {
      void courseId;
      void limit;
      void offset;
      return [...(options.courseStudentIds ?? [])];
    });

  const getProfileName: Mock<GetProfileNameFn> = vi.fn(async (userId) => {
    void userId;
    return options.profileName !== undefined
      ? options.profileName
      : "Test Learner";
  });

  const getCourseTitle: Mock<GetCourseTitleFn> = vi.fn(async (courseId) => {
    void courseId;
    return options.courseTitle !== undefined
      ? options.courseTitle
      : "Test Course";
  });

  const getOpportunityTitle: Mock<GetOpportunityTitleFn> = vi.fn(
    async (opportunityId) => {
      void opportunityId;
      return options.opportunityTitle !== undefined
        ? options.opportunityTitle
        : "Test Opportunity";
    }
  );

  const listProjectMemberIds: Mock<ListProjectMemberIdsFn> = vi.fn(
    async (projectId) => {
      void projectId;
      return [...(options.projectMemberIds ?? [])];
    }
  );

  return {
    deps: {
      enqueue,
      listRecipientsByRole,
      listCourseEnrolledStudentIds,
      getProfileName,
      getCourseTitle,
      getOpportunityTitle,
      listProjectMemberIds,
    },
    captured,
    enqueue,
    listRecipientsByRole,
    listCourseEnrolledStudentIds,
    getProfileName,
    getCourseTitle,
    getOpportunityTitle,
    listProjectMemberIds,
  };
}
