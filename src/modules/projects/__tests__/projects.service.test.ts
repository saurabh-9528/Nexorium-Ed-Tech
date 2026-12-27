import { describe, expect, it, vi } from "vitest";
import {
  joinProjectTeam,
  reviewMilestone,
} from "@/modules/projects/services/projects.service";
import type { ProjectsRepository } from "@/modules/projects/repositories/projects.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type {
  ProjectDTO,
  ProjectMemberDTO,
  ProjectMilestoneDTO,
} from "@/modules/projects/types/projects.types";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

function makeActor(id: string, role: "student" | "mentor"): AuthenticatedContext {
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

const sampleProject: ProjectDTO = {
  id: "proj-1",
  title: "EdTech Analytics",
  description: "Build analytics pipeline",
  domain: "Data Engineering",
  difficulty: "intermediate",
  maxTeamSize: 2,
  mentorId: "mentor-1",
  courseId: null,
  status: "open",
  createdBy: "mentor-1",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const sampleMilestone: ProjectMilestoneDTO = {
  id: "ms-1",
  projectId: "proj-1",
  title: "Milestone 1",
  description: "Schema design",
  dueAt: null,
  submissionUrl: "https://github.com/org/repo",
  status: "submitted",
  mentorFeedback: null,
  reviewedBy: null,
  updatedAt: new Date().toISOString(),
};

function makeRepo(members: ProjectMemberDTO[] = []): ProjectsRepository {
  return {
    listProjectsWithDetails: async () => [],
    getProjectById: async () => sampleProject,
    getStudentVerificationStatus: async () => "verified",
    createProject: async () => sampleProject,
    listProjectMembers: async () => members,
    addProjectMember: async (projectId, studentId, roleInTeam) => ({
      id: "mem-new",
      projectId,
      studentId,
      roleInTeam,
      joinedAt: new Date().toISOString(),
    }),
    createMilestone: async () => sampleMilestone,
    getMilestoneById: async () => sampleMilestone,
    submitMilestoneUrl: async () => sampleMilestone,
    reviewMilestone: async (_id, p) => ({
      ...sampleMilestone,
      status: p.status,
      mentorFeedback: p.mentorFeedback,
      reviewedBy: p.reviewedBy,
    }),
  };
}

describe("projects.service", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

  it("assigns lead to first member and enforces max_team_size capacity", async () => {
    const first = await joinProjectTeam(makeActor("stu-1", "student"), "proj-1", meta, {
      repo: makeRepo([]),
      audit: vi.fn(),
      notificationDeps: createNotificationTestDeps().deps,
    });
    expect(first.roleInTeam).toBe("lead");

    await expect(
      joinProjectTeam(makeActor("stu-3", "student"), "proj-1", meta, {
        repo: makeRepo([
          {
            id: "m1",
            projectId: "proj-1",
            studentId: "stu-1",
            roleInTeam: "lead",
            joinedAt: new Date().toISOString(),
          },
          {
            id: "m2",
            projectId: "proj-1",
            studentId: "stu-2",
            roleInTeam: "member",
            joinedAt: new Date().toISOString(),
          },
        ]),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 422, code: "UNPROCESSABLE_ENTITY" });
  });

  it("blocks duplicate team join", async () => {
    await expect(
      joinProjectTeam(makeActor("stu-1", "student"), "proj-1", meta, {
        repo: makeRepo([
          {
            id: "m1",
            projectId: "proj-1",
            studentId: "stu-1",
            roleInTeam: "lead",
            joinedAt: new Date().toISOString(),
          },
        ]),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });
  });

  it("blocks non-assigned mentor or student from reviewing milestones, allows assigned mentor", async () => {
    await expect(
      reviewMilestone(
        makeActor("stu-1", "student"),
        "ms-1",
        "approved",
        "Self-approving",
        meta,
        { repo: makeRepo(), audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      reviewMilestone(
        makeActor("mentor-other", "mentor"),
        "ms-1",
        "approved",
        "Wrong mentor",
        meta,
        { repo: makeRepo(), audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    const audit = vi.fn();
    const reviewed = await reviewMilestone(
      makeActor("mentor-1", "mentor"),
      "ms-1",
      "approved",
      "Clean architecture",
      meta,
      {
        repo: makeRepo(),
        audit,
        notificationDeps: createNotificationTestDeps().deps,
      }
    );
    expect(reviewed.status).toBe("approved");
    expect(audit).toHaveBeenCalledOnce();
  });
});
