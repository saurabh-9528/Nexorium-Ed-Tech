import { describe, expect, it, vi } from "vitest";
import {
  ASSIGNMENT_DEADLINE_PASSED_MESSAGE,
  evaluateAssignmentDeadline,
  formatAssignmentDeadline,
} from "@/modules/assessments/lib/deadline";
import { submitAssignment } from "@/modules/assessments/services/assessments.service";
import type { AssessmentsRepository } from "@/modules/assessments/repositories/assessments.repository";
import type { AssignmentDTO, SubmissionDTO } from "@/modules/assessments/types/assessments.types";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import { createAssignmentSchema } from "@/modules/assessments/schemas/assessments.schema";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };
const PDF_BUFFER = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF");

const student: AuthenticatedContext = {
  userId: "student-1",
  email: "student@nexorium.in",
  profile: {
    id: "student-1",
    email: "student@nexorium.in",
    fullName: "Test Student",
    mobile: "+919876543210",
    accountStatus: "active",
    isActive: true,
  },
  roles: [{ id: "r1", userId: "student-1", role: "student", collegeId: null }],
  activeRoles: ["student"],
  partnerCollegeId: null,
};

function makeAssignment(overrides: Partial<AssignmentDTO> = {}): AssignmentDTO {
  return {
    id: "asg-1",
    courseId: "course-1",
    moduleId: null,
    title: "REST API Assignment",
    instructions: "Submit your solution before the deadline.",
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
    submissionText: "Initial answer",
    fileStoragePath: null,
    status: "submitted",
    score: null,
    feedback: null,
    gradedBy: null,
    submittedAt: "2026-12-20T10:00:00.000Z",
    gradedAt: null,
    ...overrides,
  };
}

function makeRepo(overrides: Partial<AssessmentsRepository> = {}): AssessmentsRepository {
  const defaultAssignment = makeAssignment();
  return {
    getCourseOwnershipInfo: async () => ({ id: "course-1", instructorId: "inst-1" }),
    isStudentEnrolled: async () => true,
    createAssignment: async () => defaultAssignment,
    listCourseAssignments: async () => [defaultAssignment],
    getAssignmentById: async () => defaultAssignment,
    getSubmission: async () => null,
    getSubmissionById: async () => makeSubmission(),
    upsertSubmission: vi.fn(async (params) =>
      makeSubmission({
        submissionText: params.submissionText,
        fileStoragePath: params.fileStoragePath,
        submittedAt: params.submittedAt ?? "2026-12-20T10:00:00.000Z",
      })
    ),
    listSubmissionsForAssignment: async () => [],
    gradeSubmission: async (_id, params) => makeSubmission({ ...params }),
    uploadSubmissionFile: vi.fn(async () => {}),
    deleteSubmissionFile: vi.fn(async () => {}),
    ...overrides,
  };
}

describe("BUG-025 deadline helper (UTC, IST, boundaries, invalid)", () => {
  it("TC-001/TC-002/TC-003/TC-004: before, exactly at, 1ms after, and days after deadline", () => {
    const due = "2026-12-26T12:00:00.000Z";
    const dueMs = Date.parse(due);
    expect(evaluateAssignmentDeadline(due, dueMs - 1)).toEqual({ state: "open", canSubmit: true, dueAtMs: dueMs });
    expect(evaluateAssignmentDeadline(due, dueMs)).toEqual({ state: "open", canSubmit: true, dueAtMs: dueMs });
    expect(evaluateAssignmentDeadline(due, dueMs + 1)).toEqual({ state: "expired", canSubmit: false, dueAtMs: dueMs });
    expect(evaluateAssignmentDeadline(due, dueMs + 3 * 86_400_000).canSubmit).toBe(false);
  });

  it("TC-005: null/empty deadline remains open", () => {
    expect(evaluateAssignmentDeadline(null, Date.now())).toEqual({ state: "no_deadline", canSubmit: true, dueAtMs: null });
    expect(evaluateAssignmentDeadline("", Date.now())).toEqual({ state: "no_deadline", canSubmit: true, dueAtMs: null });
  });

  it("TC-006/TC-007/TC-008: UTC and IST offsets represent the exact same instant", () => {
    const utc = "2026-12-26T18:30:00.000Z";
    const ist = "2026-12-27T00:00:00+05:30";
    expect(Date.parse(utc)).toBe(Date.parse(ist));
    expect(evaluateAssignmentDeadline(ist, Date.parse(utc)).canSubmit).toBe(true);
    expect(evaluateAssignmentDeadline(ist, Date.parse(utc) + 1).canSubmit).toBe(false);

    // Schema accepts offset timestamps as well as Z timestamps
    expect(
      createAssignmentSchema.parse({
        title: "Offset Assignment",
        instructions: "Submit with IST offset deadline.",
        dueAt: ist,
      }).dueAt
    ).toBe(ist);
  });

  it("TC-009/TC-010/TC-011: midnight, month boundary, and year boundary precision", () => {
    const midnight = "2026-12-31T23:59:59.999Z";
    expect(evaluateAssignmentDeadline(midnight, Date.parse("2026-12-31T23:59:59.999Z")).canSubmit).toBe(true);
    expect(evaluateAssignmentDeadline(midnight, Date.parse("2027-01-01T00:00:00.000Z")).canSubmit).toBe(false);

    const monthEnd = "2026-02-28T23:59:59.000Z";
    expect(evaluateAssignmentDeadline(monthEnd, Date.parse("2026-02-28T23:59:59.000Z")).canSubmit).toBe(true);
    expect(evaluateAssignmentDeadline(monthEnd, Date.parse("2026-03-01T00:00:00.000Z")).canSubmit).toBe(false);
  });

  it("TC-012: invalid deadline string fails closed", () => {
    expect(evaluateAssignmentDeadline("not-a-date", Date.now())).toEqual({
      state: "invalid",
      canSubmit: false,
      dueAtMs: null,
    });
    expect(formatAssignmentDeadline("not-a-date")).toBe("Invalid deadline");
    expect(formatAssignmentDeadline(null)).toBe("No deadline");
  });
});

describe("BUG-025 submitAssignment server-side enforcement", () => {
  it("TC-001/TC-002: allows submission before and exactly at the deadline", async () => {
    const due = "2026-12-26T12:00:00.000Z";
    const repo = makeRepo({ getAssignmentById: async () => makeAssignment({ dueAt: due }) });
    const notificationDeps = createNotificationTestDeps().deps;

    const before = await submitAssignment(
      student,
      "asg-1",
      { submissionText: "Before deadline" },
      meta,
      null,
      {
        repo,
        audit: vi.fn(),
        now: () => new Date("2026-12-26T11:59:59.999Z"),
        notificationDeps,
      }
    );
    expect(before.submittedAt).toBe("2026-12-26T11:59:59.999Z");

    const exact = await submitAssignment(
      student,
      "asg-1",
      { submissionText: "Exact deadline" },
      meta,
      null,
      {
        repo,
        audit: vi.fn(),
        now: () => new Date(due),
        notificationDeps,
      }
    );
    expect(exact.submittedAt).toBe(due);
  });

  it("TC-003/TC-018: rejects expired submission before upload processing", async () => {
    const due = "2026-12-26T12:00:00.000Z";
    const uploadSpy = vi.fn();
    const repo = makeRepo({
      getAssignmentById: async () => makeAssignment({ dueAt: due }),
      uploadSubmissionFile: uploadSpy,
    });

    await expect(
      submitAssignment(
        student,
        "asg-1",
        { submissionText: "Late" },
        meta,
        { buffer: PDF_BUFFER, mimeType: "application/pdf" },
        { repo, audit: vi.fn(), now: () => new Date("2026-12-26T12:00:00.001Z") }
      )
    ).rejects.toMatchObject({
      statusCode: 422,
      code: "UNPROCESSABLE_ENTITY",
      message: ASSIGNMENT_DEADLINE_PASSED_MESSAGE,
    });
    expect(uploadSpy).not.toHaveBeenCalled();
  });

  it("TC-012 (service): rejects invalid deadline configuration with 500 fail-closed", async () => {
    const repo = makeRepo({
      getAssignmentById: async () => makeAssignment({ dueAt: "invalid-timestamp" }),
    });
    await expect(
      submitAssignment(student, "asg-1", { submissionText: "Attempt" }, meta, null, {
        repo,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 500, code: "INTERNAL_ERROR" });
  });

  it("TC-013/TC-014/TC-015: resubmission allowed before deadline, blocked after deadline, existing submission preserved", async () => {
    const due = "2026-12-26T12:00:00.000Z";
    const existing = makeSubmission({ status: "resubmission_requested", fileStoragePath: "student-1/old.pdf" });
    const repo = makeRepo({
      getAssignmentById: async () => makeAssignment({ dueAt: due }),
      getSubmission: async () => existing,
    });

    const ok = await submitAssignment(
      student,
      "asg-1",
      { submissionText: "Resubmitted on time" },
      meta,
      null,
      {
        repo,
        audit: vi.fn(),
        now: () => new Date("2026-12-26T11:30:00.000Z"),
        notificationDeps: createNotificationTestDeps().deps,
      }
    );
    expect(ok.fileStoragePath).toBe("student-1/old.pdf");

    await expect(
      submitAssignment(
        student,
        "asg-1",
        { submissionText: "Resubmitted late" },
        meta,
        null,
        { repo, audit: vi.fn(), now: () => new Date("2026-12-26T12:01:00.000Z") }
      )
    ).rejects.toMatchObject({ statusCode: 422, message: ASSIGNMENT_DEADLINE_PASSED_MESSAGE });
  });

  it("TC-016/TC-017: deadline extended allows submit; deadline shortened blocks submit", async () => {
    let dueAt = "2026-12-26T12:00:00.000Z";
    const now = () => new Date("2026-12-26T12:30:00.000Z");
    const repo = makeRepo({ getAssignmentById: async () => makeAssignment({ dueAt }) });

    await expect(
      submitAssignment(student, "asg-1", { submissionText: "Late before extend" }, meta, null, {
        repo,
        audit: vi.fn(),
        now,
      })
    ).rejects.toMatchObject({ statusCode: 422 });

    dueAt = "2026-12-26T13:00:00.000Z"; // extended
    const res = await submitAssignment(student, "asg-1", { submissionText: "After extend" }, meta, null, {
      repo,
      audit: vi.fn(),
      now,
      notificationDeps: createNotificationTestDeps().deps,
    });
    expect(res.submissionText).toBe("After extend");

    dueAt = "2026-12-26T12:15:00.000Z"; // shortened
    await expect(
      submitAssignment(student, "asg-1", { submissionText: "After shorten" }, meta, null, {
        repo,
        audit: vi.fn(),
        now,
      })
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it("TC-020: ineligible enrollment rejected with 403", async () => {
    const repo = makeRepo({ isStudentEnrolled: async () => false });
    await expect(
      submitAssignment(student, "asg-1", { submissionText: "No enroll" }, meta, null, {
        repo,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("TC-022/TC-023/TC-024: deadline passing during upload cleans up ONLY the new temp file and preserves old file", async () => {
    let calls = 0;
    const due = "2026-12-26T12:00:00.000Z";
    const deleteSpy = vi.fn(async () => {});
    const uploadSpy = vi.fn(async (_path: string) => {
      void _path;
    });
    const upsertSpy = vi.fn();
    const existing = makeSubmission({ fileStoragePath: "student-1/existing-valid.pdf" });

    const repo = makeRepo({
      getAssignmentById: async () => makeAssignment({ dueAt: due }),
      getSubmission: async () => existing,
      uploadSubmissionFile: uploadSpy,
      deleteSubmissionFile: deleteSpy,
      upsertSubmission: upsertSpy,
    });

    await expect(
      submitAssignment(
        student,
        "asg-1",
        { submissionText: "With file" },
        meta,
        { buffer: PDF_BUFFER, mimeType: "application/pdf" },
        {
          repo,
          audit: vi.fn(),
          now: () => {
            calls += 1;
            // First check before upload is on time; second check after upload is expired!
            return calls === 1
              ? new Date("2026-12-26T11:59:59.000Z")
              : new Date("2026-12-26T12:00:05.000Z");
          },
        }
      )
    ).rejects.toMatchObject({ statusCode: 422, message: ASSIGNMENT_DEADLINE_PASSED_MESSAGE });

    expect(uploadSpy).toHaveBeenCalledTimes(1);
    const uploadedPath = uploadSpy.mock.calls[0]?.[0] as string;
    expect(deleteSpy).toHaveBeenCalledWith(uploadedPath);
    expect(deleteSpy).not.toHaveBeenCalledWith("student-1/existing-valid.pdf");
    expect(upsertSpy).not.toHaveBeenCalled();
  });

  it("TC-023b: DB persistence failure cleans up newly uploaded temporary file", async () => {
    const deleteSpy = vi.fn(async () => {});
    const uploadSpy = vi.fn(async (_path: string) => {
      void _path;
    });
    const repo = makeRepo({
      uploadSubmissionFile: uploadSpy,
      deleteSubmissionFile: deleteSpy,
      upsertSubmission: async () => {
        throw new Error("DB error");
      },
    });

    await expect(
      submitAssignment(
        student,
        "asg-1",
        { submissionText: "Fails on save" },
        meta,
        { buffer: PDF_BUFFER, mimeType: "application/pdf" },
        { repo, audit: vi.fn(), now: () => new Date("2026-12-20T12:00:00.000Z") }
      )
    ).rejects.toThrow("DB error");

    const uploadedPath = uploadSpy.mock.calls[0]?.[0] as string;
    expect(deleteSpy).toHaveBeenCalledWith(uploadedPath);
  });
});
