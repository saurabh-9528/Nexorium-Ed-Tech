import { describe, expect, it, vi } from "vitest";
import { joinProjectTeam } from "@/modules/projects/services/projects.service";
import type { ProjectsRepository } from "@/modules/projects/repositories/projects.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type { ProjectDTO } from "@/modules/projects/types/projects.types";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

const student: AuthenticatedContext = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "stu@nexorium.in",
  profile: {
    id: "11111111-1111-4111-8111-111111111111",
    email: "stu@nexorium.in",
    fullName: "Test Student",
    mobile: null,
    accountStatus: "active",
    isActive: true,
  },
  roles: [{ id: "r1", userId: "11111111-1111-4111-8111-111111111111", role: "student", collegeId: null }],
  activeRoles: ["student"],
  partnerCollegeId: null,
};

const openProject: ProjectDTO = {
  id: "22222222-2222-4222-8222-222222222222",
  title: "Open Capstone",
  description: "Team project",
  domain: "Web",
  difficulty: "intermediate",
  maxTeamSize: 4,
  mentorId: null,
  courseId: null,
  status: "open",
  createdBy: "33333333-3333-4333-8333-333333333333",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};

function makeRepo(overrides: Partial<ProjectsRepository> = {}): ProjectsRepository {
  return {
    listProjectsWithDetails: async () => [],
    getProjectById: async () => openProject,
    getStudentVerificationStatus: async () => "verified",
    createProject: async () => openProject,
    listProjectMembers: async () => [],
    addProjectMember: async (projectId, studentId, roleInTeam) => ({
      id: "m-1",
      projectId,
      studentId,
      roleInTeam,
      joinedAt: "2026-12-01T00:00:00.000Z",
    }),
    createMilestone: async () => {
      throw new Error("unused");
    },
    getMilestoneById: async () => null,
    submitMilestoneUrl: async () => {
      throw new Error("unused");
    },
    reviewMilestone: async () => {
      throw new Error("unused");
    },
    ...overrides,
  };
}

describe("BUG-038 project join guards", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

  it("blocks joining in_progress or completed projects", async () => {
    for (const status of ["in_progress", "completed"] as const) {
      await expect(
        joinProjectTeam(student, openProject.id, meta, {
          repo: makeRepo({ getProjectById: async () => ({ ...openProject, status }) }),
          audit: vi.fn(),
        })
      ).rejects.toMatchObject({ statusCode: 422, code: "UNPROCESSABLE_ENTITY" });
    }
  });

  it("blocks unverified students from joining an open project", async () => {
    await expect(
      joinProjectTeam(student, openProject.id, meta, {
        repo: makeRepo({ getStudentVerificationStatus: async () => "pending_review" }),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("allows verified students to join an open project", async () => {
    const added = await joinProjectTeam(student, openProject.id, meta, {
      repo: makeRepo(),
      audit: vi.fn(),
      notificationDeps: createNotificationTestDeps().deps,
    });
    expect(added.roleInTeam).toBe("lead");
  });
});
