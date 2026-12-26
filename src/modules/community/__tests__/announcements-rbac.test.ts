import { describe, expect, it, vi } from "vitest";
import { InMemoryRateLimiter } from "@/shared/lib/rate-limit";
import { createPost, moderatePost } from "@/modules/community/services/community.service";
import { broadcastAnnouncement } from "@/modules/notifications/services/notifications.service";
import { ResendEmailProvider } from "@/shared/lib/email/resend.adapter";
import type { CommunityRepository } from "@/modules/community/repositories/community.repository";
import type { NotificationsRepository } from "@/modules/notifications/repositories/notifications.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type { CommunityPostDTO } from "@/modules/community/types/community.types";

const COURSE_ID = "11111111-1111-4111-8111-111111111111";
const COL_A = "22222222-2222-4222-8222-222222222222";
const COL_B = "33333333-3333-4333-8333-333333333333";
const OWNER_INST = "44444444-4444-4444-8444-444444444444";
const OTHER_INST = "55555555-5555-4555-8555-555555555555";
const STU_1 = "66666666-6666-4666-8666-666666666666";
const STU_2 = "77777777-7777-4777-8777-777777777777";
const ADMIN_1 = "88888888-8888-4888-8888-888888888888";

function actor(
  userId: string,
  role: AuthenticatedContext["activeRoles"][number],
  collegeId: string | null = null
): AuthenticatedContext {
  return {
    userId,
    email: `${userId}@nexorium.in`,
    profile: {
      id: userId,
      email: `${userId}@nexorium.in`,
      fullName: "Test User",
      mobile: null,
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId, role, collegeId }],
    activeRoles: [role],
    partnerCollegeId: role === "college_admin" ? collegeId : null,
  };
}

function makeCommunityRepo(overrides: Partial<CommunityRepository> = {}): CommunityRepository {
  return {
    hasCourseAccess: async () => true,
    getCourseInstructorId: async () => OWNER_INST,
    listPosts: async () => [],
    getPostById: async () => null,
    listRepliesForPost: async () => [],
    createPost: async (authorId, input): Promise<CommunityPostDTO> => ({
      id: "99999999-9999-4999-8999-999999999999",
      authorId,
      courseId: input.courseId ?? null,
      category: input.category,
      title: input.title,
      body: input.body,
      isPinned: false,
      isLocked: false,
      status: "active",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
    createReply: async () => {
      throw new Error("unused");
    },
    updatePostModeration: async () => {
      throw new Error("unused");
    },
    ...overrides,
  };
}

describe("BUG-029 announcement permissions and event wiring", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

  it("blocks students from publishing global or course announcements while keeping general discussion open", async () => {
    const deps = {
      repo: makeCommunityRepo(),
      rateLimiter: new InMemoryRateLimiter(),
      audit: vi.fn(),
      notify: vi.fn(),
    };

    await expect(
      createPost(
        actor(STU_1, "student"),
        { category: "announcement", title: "Fake Global", body: "Not allowed here." },
        deps
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      createPost(
        actor(STU_1, "student"),
        {
          category: "announcement",
          courseId: COURSE_ID,
          title: "Fake Course Notice",
          body: "Students cannot announce.",
        },
        deps
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    const general = await createPost(
      actor(STU_1, "student"),
      { category: "general", title: "Hello peers", body: "Excited to learn together!" },
      deps
    );
    expect(general.category).toBe("general");
  });

  it("blocks unrelated instructors from publishing global or other-course announcements", async () => {
    const deps = {
      repo: makeCommunityRepo({ getCourseInstructorId: async () => OWNER_INST }),
      rateLimiter: new InMemoryRateLimiter(),
      audit: vi.fn(),
      notify: vi.fn(),
    };

    await expect(
      createPost(
        actor(OTHER_INST, "instructor"),
        { category: "announcement", title: "Global Notice", body: "Unauthorized global." },
        deps
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      createPost(
        actor(OTHER_INST, "instructor"),
        {
          category: "announcement",
          courseId: COURSE_ID,
          title: "Other Course",
          body: "Unauthorized course.",
        },
        deps
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("allows owning instructor to publish course announcement and emits EVT-014", async () => {
    const enqueue = vi.fn().mockResolvedValue({ inserted: 2, deduplicated: 0 });
    const post = await createPost(
      actor(OWNER_INST, "instructor"),
      {
        category: "announcement",
        courseId: COURSE_ID,
        title: "Exam schedule updated",
        body: "Final assessment opens Friday at 9 AM IST.",
      },
      {
        repo: makeCommunityRepo({ getCourseInstructorId: async () => OWNER_INST }),
        rateLimiter: new InMemoryRateLimiter(),
        audit: vi.fn(),
        notify: vi.fn(),
        notificationDeps: {
          enqueue,
          listCourseEnrolledStudentIds: async () => [STU_1, STU_2, OWNER_INST],
        },
      }
    );

    expect(post.category).toBe("announcement");
    expect(enqueue).toHaveBeenCalledOnce();
    const events = enqueue.mock.calls[0]?.[0];
    expect(events[0].eventType).toBe("announcement.course");
    expect(events[0].recipientIds).toEqual([STU_1, STU_2]);
  });

  it("prevents instructors from moderating global announcement posts", async () => {
    const deps = {
      repo: makeCommunityRepo({
        getPostById: async () => ({
          id: "post-global-ann",
          authorId: ADMIN_1,
          courseId: null,
          category: "announcement",
          title: "Maintenance",
          body: "Scheduled window",
          isPinned: true,
          isLocked: false,
          status: "active",
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }),
      }),
      rateLimiter: new InMemoryRateLimiter(),
      audit: vi.fn(),
      notify: vi.fn(),
    };

    await expect(
      moderatePost(actor(OTHER_INST, "instructor"), "post-global-ann", "hide", meta, deps)
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("emits EVT-035 for global broadcast and EVT-036 for college-targeted broadcast", async () => {
    const enqueue = vi.fn().mockResolvedValue({ inserted: 1, deduplicated: 0 });
    const repo: NotificationsRepository = {
      createNotifications: async () => [],
      getRecipientEmail: async () => null,
      listForUser: async () => [],
      markReadForUser: async () => 0,
      listActiveRecipientIds: async () => [STU_1],
    };

    await broadcastAnnouncement(
      actor(ADMIN_1, "platform_admin"),
      { title: "Platform Upgrade", message: "New courses available now." },
      meta,
      { repo, emailProvider: new ResendEmailProvider(), audit: vi.fn(), notificationDeps: { enqueue } }
    );
    expect(enqueue.mock.calls[0]?.[0]?.[0]?.eventType).toBe("announcement.broadcast");

    enqueue.mockClear();
    await broadcastAnnouncement(
      actor(ADMIN_1, "college_admin", COL_A),
      { title: "Campus Drive", message: "Interviews on Monday.", targetCollegeId: COL_A },
      meta,
      { repo, emailProvider: new ResendEmailProvider(), audit: vi.fn(), notificationDeps: { enqueue } }
    );
    expect(enqueue.mock.calls[0]?.[0]?.[0]?.eventType).toBe("announcement.targeted");

    await expect(
      broadcastAnnouncement(
        actor(ADMIN_1, "college_admin", COL_A),
        { title: "Cross College", message: "Blocked message", targetCollegeId: COL_B },
        meta,
        { repo, emailProvider: new ResendEmailProvider(), audit: vi.fn(), notificationDeps: { enqueue } }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });
});
