import { describe, expect, it, vi } from "vitest";
import { InMemoryRateLimiter } from "@/shared/lib/rate-limit";
import { createPost } from "@/modules/community/services/community.service";
import type { CommunityRepository } from "@/modules/community/repositories/community.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";

const student: AuthenticatedContext = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "stu@nexorium.in",
  profile: {
    id: "11111111-1111-4111-8111-111111111111",
    email: "stu@nexorium.in",
    fullName: "Student",
    mobile: null,
    accountStatus: "active",
    isActive: true,
  },
  roles: [{ id: "r1", userId: "11111111-1111-4111-8111-111111111111", role: "student", collegeId: null }],
  activeRoles: ["student"],
  partnerCollegeId: null,
};

const repo: CommunityRepository = {
  hasCourseAccess: async () => true,
  getCourseInstructorId: async () => null,
  listPosts: async () => [],
  getPostById: async () => null,
  listRepliesForPost: async () => [],
  createPost: async (authorId, input) => ({
    id: "post-1",
    authorId,
    courseId: input.courseId ?? null,
    category: input.category,
    title: input.title,
    body: input.body,
    isPinned: false,
    isLocked: false,
    status: "active",
    createdAt: "2026-12-27T00:00:00.000Z",
    updatedAt: "2026-12-27T00:00:00.000Z",
  }),
  createReply: async () => {
    throw new Error("unused");
  },
  updatePostModeration: async () => {
    throw new Error("unused");
  },
};

describe("BUG-030 course_qa requires courseId", () => {
  it("rejects course_qa posts without courseId and allows them with courseId", async () => {
    const deps = {
      repo,
      rateLimiter: new InMemoryRateLimiter(),
      audit: vi.fn(),
      notify: vi.fn(),
    };

    await expect(
      createPost(
        student,
        { category: "course_qa", title: "SQL Question", body: "How do joins work?" },
        deps
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });

    const created = await createPost(
      student,
      {
        category: "course_qa",
        courseId: "22222222-2222-4222-8222-222222222222",
        title: "SQL Question",
        body: "How do joins work?",
      },
      deps
    );
    expect(created.courseId).toBe("22222222-2222-4222-8222-222222222222");
  });
});
