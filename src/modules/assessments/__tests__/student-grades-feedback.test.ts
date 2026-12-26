import { describe, expect, it, vi } from "vitest";
import {
  computeGradePercentage,
  getMyAssignmentSubmission,
  getMySubmissionFileUrl,
  listMySubmissionsForCourseAssignments,
  toStudentSubmissionView,
} from "@/modules/assessments/services/assessments.service";
import type { AssessmentsRepository } from "@/modules/assessments/repositories/assessments.repository";
import type { AssignmentDTO, SubmissionDTO } from "@/modules/assessments/types/assessments.types";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";

const student: AuthenticatedContext = {
  userId: "student-1",
  email: "student@nexorium.in",
  profile: {
    id: "student-1",
    email: "student@nexorium.in",
    fullName: "Aarav Sharma",
    mobile: "+919876543210",
    accountStatus: "active",
    isActive: true,
  },
  roles: [{ id: "r1", userId: "student-1", role: "student", collegeId: null }],
  activeRoles: ["student"],
  partnerCollegeId: null,
};

const instructor: AuthenticatedContext = {
  ...student,
  userId: "inst-1",
  roles: [{ id: "r2", userId: "inst-1", role: "instructor", collegeId: null }],
  activeRoles: ["instructor"],
};

function makeAssignment(overrides: Partial<AssignmentDTO> = {}): AssignmentDTO {
  return {
    id: "asg-1",
    courseId: "course-1",
    moduleId: null,
    title: "System Architecture Essay",
    instructions: "Write a concise design memo.",
    dueAt: "2026-12-31T18:30:00.000Z",
    maxScore: 100,
    allowFileUpload: true,
    createdBy: "inst-1",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeSubmission(overrides: Partial<SubmissionDTO> = {}): SubmissionDTO {
  return {
    id: "sub-1",
    assignmentId: "asg-1",
    studentId: "student-1",
    submissionText: "https://example.com/submission",
    fileStoragePath: "student-1/550e8400-e29b-41d4-a716-446655440000.pdf",
    status: "submitted",
    score: null,
    feedback: null,
    gradedBy: "inst-1",
    submittedAt: "2026-12-20T10:00:00.000Z",
    gradedAt: null,
    ...overrides,
  };
}

function makeRepo(overrides: Partial<AssessmentsRepository> = {}): AssessmentsRepository {
  return {
    getCourseOwnershipInfo: async () => ({ id: "course-1", instructorId: "inst-1" }),
    isStudentEnrolled: async () => true,
    createAssignment: async () => makeAssignment(),
    listCourseAssignments: async () => [makeAssignment()],
    getAssignmentById: async () => makeAssignment(),
    getSubmission: async () => null,
    getSubmissionById: async () => makeSubmission(),
    upsertSubmission: async () => makeSubmission(),
    listSubmissionsForAssignment: async () => [],
    gradeSubmission: async (_id, params) => makeSubmission({ ...params }),
    uploadSubmissionFile: async () => {},
    listStudentSubmissionsForAssignments: async () => [],
    createSubmissionFileSignedUrl: async () => "https://storage.local/signed/sub.pdf?token=syn",
    ...overrides,
  };
}

describe("BUG-026 student submission, grades & feedback", () => {
  it("TC-001: student without submission receives null submission and canSubmit=true before deadline", async () => {
    const res = await getMyAssignmentSubmission(student, "asg-1", {
      repo: makeRepo(),
      audit: vi.fn(),
      now: () => new Date("2026-12-20T12:00:00.000Z"),
    });
    expect(res.submission).toBeNull();
    expect(res.canSubmit).toBe(true);
  });

  it("TC-002/TC-003/TC-038: pending submission hides internal storage path, grader PII, and shows null score (not 0)", async () => {
    const res = await getMyAssignmentSubmission(student, "asg-1", {
      repo: makeRepo({ getSubmission: async () => makeSubmission() }),
      audit: vi.fn(),
      now: () => new Date("2026-12-20T12:00:00.000Z"),
    });
    expect(res.submission).toMatchObject({
      status: "submitted",
      score: null,
      percentage: null,
      hasFile: true,
      submittedFileName: "550e8400-e29b-41d4-a716-446655440000.pdf",
      canResubmit: true,
    });
    expect("fileStoragePath" in (res.submission ?? {})).toBe(false);
    expect("gradedBy" in (res.submission ?? {})).toBe(false);
  });

  it("TC-004/TC-005/TC-008/TC-009: graded score, legitimate zero score, and percentage edge cases", () => {
    expect(computeGradePercentage(87, 100)).toBe(87);
    expect(computeGradePercentage(0, 100)).toBe(0);
    expect(computeGradePercentage(null, 100)).toBeNull();
    expect(computeGradePercentage(50, 0)).toBeNull();

    const zero = toStudentSubmissionView(
      makeAssignment({ maxScore: 100 }),
      makeSubmission({ status: "graded", score: 0, feedback: "Incomplete", gradedAt: "2026-12-22T09:00:00.000Z" }),
      Date.parse("2026-12-25T00:00:00.000Z")
    );
    expect(zero.score).toBe(0);
    expect(zero.percentage).toBe(0);
    expect(zero.canResubmit).toBe(false);
  });

  it("TC-010/TC-012/TC-013: preserves multiline, Hindi, and Unicode feedback verbatim", () => {
    const feedback = "अच्छा प्रयास!\nLine 2: Improve error handling — ✅ 100%";
    const view = toStudentSubmissionView(
      makeAssignment(),
      makeSubmission({ status: "graded", score: 92, feedback, gradedAt: "2026-12-22T09:00:00.000Z" })
    );
    expect(view.feedback).toBe(feedback);
    expect(view.score).toBe(92);
    expect(view.percentage).toBe(92);
  });

  it("TC-018/TC-019: expired deadline preserves existing submission and grade while blocking resubmission", async () => {
    const res = await getMyAssignmentSubmission(student, "asg-1", {
      repo: makeRepo({
        getSubmission: async () =>
          makeSubmission({ status: "graded", score: 88, feedback: "Well done", gradedAt: "2026-12-22T09:00:00.000Z" }),
      }),
      audit: vi.fn(),
      now: () => new Date("2027-01-10T00:00:00.000Z"),
    });
    expect(res.submission?.score).toBe(88);
    expect(res.submission?.feedback).toBe("Well done");
    expect(res.submission?.canResubmit).toBe(false);
    expect(res.canSubmit).toBe(false);
  });

  it("TC-025/TC-026/TC-030: signed file access enforces enrollment, returns bounded URL, and handles missing file", async () => {
    const ok = await getMySubmissionFileUrl(student, "asg-1", {
      repo: makeRepo({ getSubmission: async () => makeSubmission() }),
      audit: vi.fn(),
      now: () => new Date("2026-12-26T10:00:00.000Z"),
    });
    expect(ok.url).toContain("token=syn");
    expect(ok.fileName).toBe("550e8400-e29b-41d4-a716-446655440000.pdf");
    expect(ok.expiresAt).toBe("2026-12-26T10:05:00.000Z");

    await expect(
      getMySubmissionFileUrl(student, "asg-1", {
        repo: makeRepo({ getSubmission: async () => makeSubmission(), createSubmissionFileSignedUrl: async () => null }),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      getMySubmissionFileUrl(student, "asg-1", {
        repo: makeRepo({ isStudentEnrolled: async () => false }),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("TC-029/TC-030: rejects non-student role and non-enrolled student on retrieval", async () => {
    await expect(
      getMyAssignmentSubmission(instructor, "asg-1", { repo: makeRepo(), audit: vi.fn() })
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      getMyAssignmentSubmission(student, "asg-1", {
        repo: makeRepo({ isStudentEnrolled: async () => false }),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("batched My Learning lookup queries student submissions once and maps by assignmentId", async () => {
    const batchSpy = vi.fn(async () => [makeSubmission({ status: "graded", score: 75 })]);
    const map = await listMySubmissionsForCourseAssignments(
      student,
      "course-1",
      [makeAssignment()],
      { repo: makeRepo({ listStudentSubmissionsForAssignments: batchSpy }), audit: vi.fn() }
    );
    expect(batchSpy).toHaveBeenCalledTimes(1);
    expect(map["asg-1"]?.score).toBe(75);
  });
});
