import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import { getRateLimiter, type RateLimiter } from "@/shared/lib/rate-limit";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import { sendNotification } from "@/modules/notifications/services/notifications.service";
import {
  emitCourseAnnouncementEvent,
  type BusinessEventProducerDeps,
} from "@/modules/notifications/events";
import {
  defaultCommunityRepository,
  type CommunityRepository,
} from "@/modules/community/repositories/community.repository";
import type {
  CreatePostInput,
  ListPostsQuery,
  ModeratePostInput,
} from "@/modules/community/schemas/community.schema";

export interface CommunityServiceDeps {
  repo: CommunityRepository;
  rateLimiter: RateLimiter;
  audit: typeof writeAuditLog;
  notify: typeof sendNotification;
  notificationDeps?: BusinessEventProducerDeps;
}

const defaultDeps: CommunityServiceDeps = {
  repo: defaultCommunityRepository,
  rateLimiter: getRateLimiter(),
  audit: writeAuditLog,
  notify: sendNotification,
};

function isPlatformModerator(actor: AuthenticatedContext): boolean {
  return (
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin")
  );
}

async function assertCourseCommunityAccess(
  actor: AuthenticatedContext,
  courseId: string,
  repo: CommunityRepository
): Promise<void> {
  if (isPlatformModerator(actor)) return;
  const hasAccess = await repo.hasCourseAccess(courseId, actor.userId);
  if (!hasAccess) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Active course enrollment or instructor access is required for this course Q&A."
    );
  }
}

export async function listPosts(
  viewer: AuthenticatedContext,
  filters: ListPostsQuery,
  deps: CommunityServiceDeps = defaultDeps
) {
  if (filters.courseId) {
    await assertCourseCommunityAccess(viewer, filters.courseId, deps.repo);
  }
  return deps.repo.listPosts(filters, isPlatformModerator(viewer));
}

export async function getPostWithReplies(
  viewer: AuthenticatedContext,
  postId: string,
  deps: CommunityServiceDeps = defaultDeps
) {
  const post = await deps.repo.getPostById(postId);
  if (!post || post.status === "deleted") {
    throw new ApiError(404, "NOT_FOUND", "Post not found.");
  }

  const isMod = isPlatformModerator(viewer);
  if (post.status === "hidden" && !isMod && post.authorId !== viewer.userId) {
    throw new ApiError(404, "NOT_FOUND", "Post not found.");
  }

  if (post.courseId) {
    await assertCourseCommunityAccess(viewer, post.courseId, deps.repo);
  }

  const replies = await deps.repo.listRepliesForPost(postId, isMod);
  return { ...post, replies };
}

async function assertAnnouncementPublishPermission(
  actor: AuthenticatedContext,
  courseId: string | null | undefined,
  repo: CommunityRepository
): Promise<void> {
  if (isPlatformModerator(actor)) return;

  if (!courseId) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only platform or super administrators can publish global announcements."
    );
  }

  if (actor.activeRoles.includes("instructor")) {
    const instructorId = await repo.getCourseInstructorId(courseId);
    if (instructorId && instructorId === actor.userId) {
      return;
    }
  }

  throw new ApiError(
    403,
    "FORBIDDEN",
    "Only the owning course instructor or platform administrator can publish course announcements."
  );
}

export async function createPost(
  actor: AuthenticatedContext,
  input: CreatePostInput,
  deps: CommunityServiceDeps = defaultDeps
) {
  const rl = await deps.rateLimiter.check(`community:write:${actor.userId}`, 15, 60);
  if (!rl.allowed) {
    throw new ApiError(429, "RATE_LIMITED", "Too many community posts. Slow down.");
  }

  if (input.category === "course_qa" && !input.courseId) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "A course must be selected for Course Q&A posts."
    );
  }

  if (input.courseId) {
    await assertCourseCommunityAccess(actor, input.courseId, deps.repo);
  }

  if (input.category === "announcement") {
    await assertAnnouncementPublishPermission(actor, input.courseId, deps.repo);
  }

  const created = await deps.repo.createPost(actor.userId, input);

  if (created.category === "announcement" && created.courseId) {
    await emitCourseAnnouncementEvent(
      {
        postId: created.id,
        courseId: created.courseId,
        authorId: actor.userId,
        title: created.title,
        message: created.body.slice(0, 200),
        actionUrl: `/dashboard/community`,
      },
      deps.notificationDeps
    );
  }

  return created;
}

export async function replyToPost(
  actor: AuthenticatedContext,
  postId: string,
  body: string,
  deps: CommunityServiceDeps = defaultDeps
) {
  const rl = await deps.rateLimiter.check(`community:write:${actor.userId}`, 20, 60);
  if (!rl.allowed) {
    throw new ApiError(429, "RATE_LIMITED", "Too many replies. Slow down.");
  }

  const post = await deps.repo.getPostById(postId);
  if (!post || post.status !== "active") {
    throw new ApiError(404, "NOT_FOUND", "Post not found.");
  }

  if (post.isLocked) {
    throw new ApiError(
      422,
      "UNPROCESSABLE_ENTITY",
      "This discussion thread is locked and cannot accept new replies."
    );
  }

  if (post.courseId) {
    await assertCourseCommunityAccess(actor, post.courseId, deps.repo);
  }

  const reply = await deps.repo.createReply(postId, actor.userId, body);

  if (post.authorId !== actor.userId) {
    await deps.notify({
      recipientId: post.authorId,
      type: "community",
      title: "New reply to your post",
      message: `Someone replied to "${post.title}".`,
      actionUrl: `/dashboard/community`,
    });
  }

  return reply;
}

export async function moderatePost(
  actor: AuthenticatedContext,
  postId: string,
  action: ModeratePostInput["action"],
  meta: RequestMeta,
  deps: CommunityServiceDeps = defaultDeps
) {
  const post = await deps.repo.getPostById(postId);
  if (!post) {
    throw new ApiError(404, "NOT_FOUND", "Post not found.");
  }

  const isAdmin = isPlatformModerator(actor);
  let isCourseInstructor = false;
  if (!isAdmin && post.courseId && actor.activeRoles.includes("instructor")) {
    const instructorId = await deps.repo.getCourseInstructorId(post.courseId);
    isCourseInstructor = instructorId === actor.userId;
  }

  if (!isAdmin && !isCourseInstructor) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Moderator or owning course instructor privileges required."
    );
  }

  const updateMap: Record<
    ModeratePostInput["action"],
    Partial<{ status: "active" | "hidden"; isPinned: boolean; isLocked: boolean }>
  > = {
    hide: { status: "hidden" },
    restore: { status: "active" },
    pin: { isPinned: true },
    unpin: { isPinned: false },
    lock: { isLocked: true },
    unlock: { isLocked: false },
  };

  const updated = await deps.repo.updatePostModeration(postId, updateMap[action]);

  await deps.audit({
    actorId: actor.userId,
    actorRole: isAdmin ? "admin" : "instructor",
    action: `community.post.${action}`,
    targetType: "community_post",
    targetId: postId,
    metadata: { action },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return updated;
}
