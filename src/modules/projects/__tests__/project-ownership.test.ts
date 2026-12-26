import { describe, expect, it, vi } from "vitest";
import {
  createMilestone,
  reviewMilestone,
  submitMilestoneWork,
} from "@/modules/projects/services/projects.service";
import type { ProjectsRepository } from "@/modules/projects/repositories/projects.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type { ProjectDTO, ProjectMilestoneDTO } from "@/modules/projects/types/projects.types";

const PROJ_ID = "11111111-1111-4111-8111-111111111111";
const COURSE_ID = "22222222-2222-4222-8222-222222222222";
const MS_ID = "33333333-3333-4333-8333-333333333333";
const MENTOR_ASSIGNED = "44444444-4444-4444-8444-444444444444";
const MENTOR_OTHER = "55555555-5555-4555-8555-555555555555";
const INST_OWNER = "66666666-6666-4666-8666-666666666666";
const INST_OTHER = "77777777-7777-4777-8777-777777777777";
const STU_MEMBER = "88888888-8888-4888-8888-888888888888";
const STU_OUTSIDER = "99999999-9999-4999-8999-999999999999";

function actor(
  userId: string,
  role: AuthenticatedContext["activeRoles"][number]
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
    roles: [{ id: "r1", userId, role, collegeId: null }],
    activeRoles: [role],
    partnerCollegeId: null,
  };
}

const baseProject: ProjectDTO = {
  id: PROJ_ID,
  title: "Smart Grid Capstone",
  description: "Build a telemetry dashboard.",
  domain: "IoT",
  difficulty: "intermediate",
  maxTeamSize: 4,
  mentorId: MENTOR_ASSIGNED,
  courseId: COURSE_ID,
  status: "in_progress",
  createdBy: STU_MEMBER,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

const baseMilestone: ProjectMilestoneDTO = {
  id: MS_ID,
  projectId: PROJ_ID,
  title: "Phase 1 Prototype",
  description: "Working API prototype",
  dueAt: null,
  submissionUrl: "https://example.com/repo",
  status: "submitted",
  mentorFeedback: null,
  reviewedBy: null,
  updatedAt: "2026-12-02T00:00:00.000Z",
};

function makeRepo(overrides: Partial<ProjectsRepository> = {}): ProjectsRepository {
  return {
    listProjectsWithDetails: async () => [],
    getProjectById: async () => baseProject,
    getCourseInstructorId: async () => INST_OWNER,
    getStudentVerificationStatus: async () => "verified",
    createProject: async () => baseProject,
    listProjectMembers: async () => [
      {
        id: "m1",
        projectId: PROJ_ID,
        studentId: STU_MEMBER,
        roleInTeam: "lead",
        joinedAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    addProjectMember: async () => {
      throw new Error("unused");
    },
    createMilestone: async (_pid, input) => ({
      ...baseMilestone,
      title: input.title,
      description: input.description,
    }),
    getMilestoneById: async () => baseMilestone,
    submitMilestoneUrl: async (_id, url) => ({
      ...baseMilestone,
      submissionUrl: url,
      status: "submitted",
    }),
    reviewMilestone: async (_id, params) => ({
      ...baseMilestone,
      status: params.status,
      mentorFeedback: params.mentorFeedback,
      reviewedBy: params.reviewedBy,
    }),
    ...overrides,
  };
}

describe("BUG-037 project ownership enforcement", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

  it("blocks unrelated instructors and mentors from creating or reviewing milestones", async () => {
    const deps = { repo: makeRepo(), audit: vi.fn() };

    await expect(
      createMilestone(actor(INST_OTHER, "instructor"), PROJ_ID, {
        title: "Unauthorized MS",
        description: "Should fail",
      }, deps)
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      reviewMilestone(actor(INST_OTHER, "instructor"), MS_ID, "approved", "Nope", meta, deps)
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      reviewMilestone(actor(MENTOR_OTHER, "mentor"), MS_ID, "approved", "Nope", meta, deps)
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("prevents student project creators from self-approving or adding milestones", async () => {
    const deps = { repo: makeRepo(), audit: vi.fn() };

    await expect(
      createMilestone(actor(STU_MEMBER, "student"), PROJ_ID, {
        title: "Self MS",
        description: "Blocked",
      }, deps)
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      reviewMilestone(actor(STU_MEMBER, "student"), MS_ID, "approved", "Self ok", meta, deps)
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("allows assigned mentor and owning course instructor to manage and review milestones with notifications", async () => {
    const enqueue = vi.fn().mockResolvedValue({ inserted: 1, deduplicated: 0 });
    const deps = {
      repo: makeRepo(),
      audit: vi.fn(),
      notificationDeps: {
        enqueue,
        listProjectMemberIds: async () => [STU_MEMBER],
      },
    };

    await createMilestone(
      actor(MENTOR_ASSIGNED, "mentor"),
      PROJ_ID,
      { title: "Architecture Review", description: "Submit diagrams" },
      deps
    );
    expect(enqueue.mock.calls[0]?.[0]?.[0]?.eventType).toBe("project.milestone.created");

    enqueue.mockClear();
    const reviewed = await reviewMilestone(
      actor(INST_OWNER, "instructor"),
      MS_ID,
      "approved",
      "Solid work!",
      meta,
      deps
    );
    expect(reviewed.status).toBe("approved");
    expect(enqueue.mock.calls[0]?.[0]?.[0]?.eventType).toBe("project.milestone.reviewed");
  });

  it("blocks non-members and archived projects on milestone submission", async () => {
    await expect(
      submitMilestoneWork(actor(STU_OUTSIDER, "student"), MS_ID, "https://example.com", {
        repo: makeRepo(),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      submitMilestoneWork(actor(STU_MEMBER, "student"), MS_ID, "https://example.com", {
        repo: makeRepo({
          getProjectById: async () => ({ ...baseProject, status: "archived" }),
        }),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 404, code: "NOT_FOUND" });
  });
});
