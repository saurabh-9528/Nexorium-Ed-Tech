import { describe, expect, it, vi } from "vitest";
import { InMemoryRateLimiter } from "@/shared/lib/rate-limit";
import {
  listPosts,
  moderatePost,
  replyToPost,
} from "@/modules/community/services/community.service";
import type { CommunityRepository } from "@/modules/community/repositories/community.repository";
import type {
  CommunityPostDTO,
  CommunityReplyDTO,
} from "@/modules/community/types/community.types";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";

function makeActor(
  id: string,
  role: "student" | "platform_admin" | "instructor"
): AuthenticatedContext {
  return {
    userId: id,
    email: `${id}@nexorium.in`,
    profile: {
      id,
      email: `${id}@nexorium.in`,
      fullName: id,
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: id, role, collegeId: null }],
    activeRoles: [role],
    partnerCollegeId: null,
  };
}

const samplePost: CommunityPostDTO = {
  id: "post-1",
  authorId: "stu-1",
  courseId: null,
  category: "general",
  title: "Welcome thread",
  body: "Hello everyone",
  isPinned: false,
  isLocked: false,
  status: "active",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const sampleReply: CommunityReplyDTO = {
  id: "rep-1",
  postId: "post-1",
  authorId: "stu-2",
  body: "Hi!",
  isAcceptedAnswer: false,
  status: "active",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function makeRepo(overrides: Partial<CommunityRepository> = {}): CommunityRepository {
  return {
    hasCourseAccess: async () => false,
    getCourseInstructorId: async () => "inst-1",
    listPosts: async () => [samplePost],
    getPostById: async () => samplePost,
    listRepliesForPost: async () => [sampleReply],
    createPost: async () => samplePost,
    createReply: async () => sampleReply,
    updatePostModeration: async (_id, f) => ({ ...samplePost, ...f }),
    ...overrides,
  };
}

describe("community.service", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

  it("blocks replies to locked posts", async () => {
    await expect(
      replyToPost(makeActor("stu-2", "student"), "post-1", "Trying to reply", {
        repo: makeRepo({
          getPostById: async () => ({ ...samplePost, isLocked: true }),
        }),
        rateLimiter: new InMemoryRateLimiter(),
        audit: vi.fn(),
        notify: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 422, code: "UNPROCESSABLE_ENTITY" });
  });

  it("blocks non-enrolled students from accessing course-scoped posts", async () => {
    await expect(
      listPosts(
        makeActor("stu-2", "student"),
        { courseId: "course-1" },
        {
          repo: makeRepo({ hasCourseAccess: async () => false }),
          rateLimiter: new InMemoryRateLimiter(),
          audit: vi.fn(),
          notify: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("blocks students from moderating posts, allows platform_admin with audit log", async () => {
    const deps = {
      repo: makeRepo(),
      rateLimiter: new InMemoryRateLimiter(),
      audit: vi.fn(),
      notify: vi.fn(),
    };

    await expect(
      moderatePost(makeActor("stu-1", "student"), "post-1", "pin", meta, deps)
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    const pinned = await moderatePost(
      makeActor("admin-1", "platform_admin"),
      "post-1",
      "pin",
      meta,
      deps
    );
    expect(pinned.isPinned).toBe(true);
    expect(deps.audit).toHaveBeenCalledOnce();
  });
});
