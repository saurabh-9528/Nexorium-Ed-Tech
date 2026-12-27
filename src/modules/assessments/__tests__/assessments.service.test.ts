import { describe, expect, it, vi } from "vitest";
import {
  gradeSubmission,
  submitAssignment,
} from "@/modules/assessments/services/assessments.service";
import type { AssessmentsRepository } from "@/modules/assessments/repositories/assessments.repository";
import type {
  AssignmentDTO,
  SubmissionDTO,
} from "@/modules/assessments/types/assessments.types";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

const sampleAssignment: AssignmentDTO = {
  id: "asg-1",
  courseId: "course-1",
  moduleId: null,
  title: "Build REST API",
  instructions: "Submit repo link or PDF",
  dueAt: null,
  maxScore: 100,
  allowFileUpload: true,
  createdBy: "instructor-a",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const sampleSubmission: SubmissionDTO = {
  id: "sub-1",
  assignmentId: "asg-1",
  studentId: "student-1",
  submissionText: "https://github.com/example/repo",
  fileStoragePath: null,
  status: "submitted",
  score: null,
  feedback: null,
  gradedBy: null,
  submittedAt: new Date().toISOString(),
  gradedAt: null,
};

function makeActor(id: string, role: "student" | "instructor"): AuthenticatedContext {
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

function makeRepo(overrides: Partial<AssessmentsRepository> = {}): AssessmentsRepository {
  return {
    getCourseOwnershipInfo: async () => ({
      id: "course-1",
      instructorId: "instructor-a",
    }),
    isStudentEnrolled: async () => true,
    createAssignment: async () => sampleAssignment,
    listCourseAssignments: async () => [sampleAssignment],
    getAssignmentById: async () => sampleAssignment,
    getSubmission: async () => null,
    getSubmissionById: async () => sampleSubmission,
    upsertSubmission: async () => sampleSubmission,
    listSubmissionsForAssignment: async () => [sampleSubmission],
    gradeSubmission: async (_id, params) => ({
      ...sampleSubmission,
      ...params,
      gradedAt: new Date().toISOString(),
    }),
    uploadSubmissionFile: async () => {},
    ...overrides,
  };
}

describe("assessments.service", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

  it("prevents student from overwriting an already-graded submission", async () => {
    await expect(
      submitAssignment(
        makeActor("student-1", "student"),
        "asg-1",
        { submissionText: "Updated answer" },
        meta,
        null,
        {
          repo: makeRepo({
            getSubmission: async () => ({ ...sampleSubmission, status: "graded", score: 90 }),
          }),
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 422, code: "UNPROCESSABLE_ENTITY" });
  });

  it("blocks Instructor B from grading Instructor A's course submission", async () => {
    await expect(
      gradeSubmission(
        makeActor("instructor-b", "instructor"),
        "sub-1",
        { status: "graded", score: 85, feedback: "Good work" },
        meta,
        { repo: makeRepo(), audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("rejects score exceeding assignment maxScore", async () => {
    await expect(
      gradeSubmission(
        makeActor("instructor-a", "instructor"),
        "sub-1",
        { status: "graded", score: 120, feedback: "Too high" },
        meta,
        { repo: makeRepo(), audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });
  });

  it("allows owning instructor to grade within bounds and logs audit", async () => {
    const audit = vi.fn();
    const graded = await gradeSubmission(
      makeActor("instructor-a", "instructor"),
      "sub-1",
      { status: "graded", score: 92, feedback: "Well structured" },
      meta,
      {
        repo: makeRepo(),
        audit,
        notificationDeps: createNotificationTestDeps().deps,
      }
    );

    expect(graded.status).toBe("graded");
    expect(graded.score).toBe(92);
    expect(audit).toHaveBeenCalledOnce();
  });
});
