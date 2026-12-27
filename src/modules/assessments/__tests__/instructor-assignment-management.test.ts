import { describe, expect, it, vi } from "vitest";
import {
  createAssignment,
  getInstructorSubmissionFileUrl,
  getMyAssignmentSubmission,
  gradeSubmission,
  listAssignmentSubmissions,
  submitAssignment,
} from "@/modules/assessments/services/assessments.service";
import {
  createAssignmentSchema,
  gradeSubmissionSchema,
} from "@/modules/assessments/schemas/assessments.schema";
import type { AssessmentsRepository } from "@/modules/assessments/repositories/assessments.repository";
import type { AssignmentDTO, SubmissionDTO } from "@/modules/assessments/types/assessments.types";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

const meta: RequestMeta = {
  ipAddress: "127.0.0.1",
  userAgent: "vitest",
};

const baseProfile = {
  email: "user@nexorium.in",
  fullName: "Test User",
  mobile: "+919876543210",
  accountStatus: "active" as const,
  isActive: true,
};

const ownerInstructor: AuthenticatedContext = {
  userId: "inst-owner",
  email: "inst-owner@nexorium.in",
  profile: { ...baseProfile, id: "inst-owner", email: "inst-owner@nexorium.in", fullName: "Owner Instructor" },
  roles: [{ id: "r-inst-1", userId: "inst-owner", role: "instructor", collegeId: null }],
  activeRoles: ["instructor"],
  partnerCollegeId: null,
};

const otherInstructor: AuthenticatedContext = {
  userId: "inst-other",
  email: "inst-other@nexorium.in",
  profile: { ...baseProfile, id: "inst-other", email: "inst-other@nexorium.in", fullName: "Other Instructor" },
  roles: [{ id: "r-inst-2", userId: "inst-other", role: "instructor", collegeId: null }],
  activeRoles: ["instructor"],
  partnerCollegeId: null,
};

const mentorUser: AuthenticatedContext = {
  userId: "mentor-1",
  email: "mentor@nexorium.in",
  profile: { ...baseProfile, id: "mentor-1", email: "mentor@nexorium.in", fullName: "Course Mentor" },
  roles: [{ id: "r-mentor", userId: "mentor-1", role: "mentor", collegeId: null }],
  activeRoles: ["mentor"],
  partnerCollegeId: null,
};

const adminUser: AuthenticatedContext = {
  userId: "admin-1",
  email: "admin@nexorium.in",
  profile: { ...baseProfile, id: "admin-1", email: "admin@nexorium.in", fullName: "Platform Admin" },
  roles: [{ id: "r-admin", userId: "admin-1", role: "platform_admin", collegeId: null }],
  activeRoles: ["platform_admin"],
  partnerCollegeId: null,
};

const studentUser: AuthenticatedContext = {
  userId: "student-1",
  email: "student@nexorium.in",
  profile: { ...baseProfile, id: "student-1", email: "student@nexorium.in", fullName: "Aarav Sharma" },
  roles: [{ id: "r-stu", userId: "student-1", role: "student", collegeId: null }],
  activeRoles: ["student"],
  partnerCollegeId: null,
};

function makeAssignment(overrides: Partial<AssignmentDTO> = {}): AssignmentDTO {
  return {
    id: "asg-1",
    courseId: "course-1",
    moduleId: null,
    title: "API Architecture Essay",
    instructions: "Write a clear REST API design memo.",
    dueAt: "2026-12-31T18:30:00.000Z",
    maxScore: 100,
    allowFileUpload: true,
    createdBy: "inst-owner",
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
    gradedBy: null,
    submittedAt: "2026-12-20T10:00:00.000Z",
    gradedAt: null,
    ...overrides,
  };
}

function makeRepo(overrides: Partial<AssessmentsRepository> = {}): AssessmentsRepository {
  return {
    getCourseOwnershipInfo: async () => ({ id: "course-1", instructorId: "inst-owner" }),
    isStudentEnrolled: async () => true,
    createAssignment: async (_courseId, createdBy, input) =>
      makeAssignment({
        title: input.title,
        instructions: input.instructions,
        dueAt: input.dueAt ?? null,
        maxScore: input.maxScore,
        allowFileUpload: input.allowFileUpload,
        createdBy,
      }),
    listCourseAssignments: async () => [makeAssignment()],
    getAssignmentById: async () => makeAssignment(),
    getSubmission: async () => null,
    getSubmissionById: async () => makeSubmission(),
    upsertSubmission: async (params) =>
      makeSubmission({
        submissionText: params.submissionText,
        fileStoragePath: params.fileStoragePath,
        submittedAt: params.submittedAt ?? "2026-12-20T10:00:00.000Z",
      }),
    listSubmissionsForAssignment: async () => [makeSubmission()],
    gradeSubmission: async (id, params) =>
      makeSubmission({
        id,
        status: params.status,
        score: params.score,
        feedback: params.feedback,
        gradedBy: params.gradedBy,
        gradedAt: "2026-12-21T12:00:00.000Z",
      }),
    uploadSubmissionFile: async () => {},
    listStudentSubmissionsForAssignments: async () => [],
    createSubmissionFileSignedUrl: async () => "https://storage.local/signed/sub.pdf?token=syn",
    ...overrides,
  };
}

describe("BUG-027 instructor assignment management", () => {
  it("validates assignment creation schema (title, instructions, maxScore, timezone-aware deadline)", () => {
    expect(
      createAssignmentSchema.safeParse({
        title: "   ",
        instructions: "Valid instructions here",
        maxScore: 100,
      }).success
    ).toBe(false);

    expect(
      createAssignmentSchema.safeParse({
        title: "Valid Title",
        instructions: "Valid instructions here",
        maxScore: 0,
      }).success
    ).toBe(false);

    expect(
      createAssignmentSchema.safeParse({
        title: "Valid Title",
        instructions: "Valid instructions here",
        maxScore: 1001,
      }).success
    ).toBe(false);

    // Optional null deadline and IST offset deadline are accepted
    expect(
      createAssignmentSchema.safeParse({
        title: "No Deadline Task",
        instructions: "Complete whenever ready",
        dueAt: null,
        maxScore: 50,
      }).success
    ).toBe(true);

    expect(
      createAssignmentSchema.safeParse({
        title: "IST Deadline Task",
        instructions: "Submit before midnight IST",
        dueAt: "2026-12-31T23:59:59+05:30",
        maxScore: 100,
      }).success
    ).toBe(true);

    // Naive timestamp without offset is rejected
    expect(
      createAssignmentSchema.safeParse({
        title: "Naive Deadline Task",
        instructions: "Submit before midnight",
        dueAt: "2026-12-31T23:59:59",
        maxScore: 100,
      }).success
    ).toBe(false);
  });

  it("enforces ownership on assignment creation (owner and admin allowed; student/other instructor rejected)", async () => {
    const audit = vi.fn();
    const repo = makeRepo();
    const notificationDeps = createNotificationTestDeps().deps;

    const created = await createAssignment(
      ownerInstructor,
      "course-1",
      {
        title: "Week 1 Essay",
        instructions: "Explain idempotency in distributed APIs.",
        dueAt: "2026-12-31T23:59:59+05:30",
        maxScore: 100,
        allowFileUpload: true,
      },
      meta,
      { repo, audit, notificationDeps }
    );
    expect(created.title).toBe("Week 1 Essay");
    expect(audit).toHaveBeenCalledTimes(1);

    const byAdmin = await createAssignment(
      adminUser,
      "course-1",
      {
        title: "Admin Created Task",
        instructions: "Admin assignment instructions.",
        dueAt: null,
        maxScore: 40,
        allowFileUpload: false,
      },
      meta,
      { repo, audit, notificationDeps }
    );
    expect(byAdmin.createdBy).toBe("admin-1");

    await expect(
      createAssignment(
        otherInstructor,
        "course-1",
        {
          title: "Unauthorized",
          instructions: "Should fail ownership check.",
          maxScore: 100,
          allowFileUpload: true,
        },
        meta,
        { repo, audit, notificationDeps }
      )
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      createAssignment(
        studentUser,
        "course-1",
        {
          title: "Unauthorized Student",
          instructions: "Should fail role check.",
          maxScore: 100,
          allowFileUpload: true,
        },
        meta,
        { repo, audit, notificationDeps }
      )
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("validates instructor file access (owner/mentor/admin allowed; student/other instructor 403; missing 404; unavailable 503)", async () => {
    const repo = makeRepo();

    const ownerUrl = await getInstructorSubmissionFileUrl(ownerInstructor, "sub-1", {
      repo,
      audit: vi.fn(),
      now: () => new Date("2026-12-26T10:00:00.000Z"),
    });
    expect(ownerUrl.url).toContain("token=syn");
    expect(ownerUrl.fileName).toBe("550e8400-e29b-41d4-a716-446655440000.pdf");
    expect(ownerUrl.expiresAt).toBe("2026-12-26T10:05:00.000Z");

    await expect(
      getInstructorSubmissionFileUrl(mentorUser, "sub-1", { repo, audit: vi.fn() })
    ).resolves.toMatchObject({ assignmentId: "asg-1" });

    await expect(
      getInstructorSubmissionFileUrl(adminUser, "sub-1", { repo, audit: vi.fn() })
    ).resolves.toMatchObject({ assignmentId: "asg-1" });

    await expect(
      getInstructorSubmissionFileUrl(otherInstructor, "sub-1", { repo, audit: vi.fn() })
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      getInstructorSubmissionFileUrl(studentUser, "sub-1", { repo, audit: vi.fn() })
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      getInstructorSubmissionFileUrl(ownerInstructor, "sub-1", {
        repo: makeRepo({ getSubmissionById: async () => makeSubmission({ fileStoragePath: null }) }),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      getInstructorSubmissionFileUrl(ownerInstructor, "sub-1", {
        repo: makeRepo({ createSubmissionFileSignedUrl: async () => null }),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      getInstructorSubmissionFileUrl(ownerInstructor, "sub-1", {
        repo: makeRepo({ createSubmissionFileSignedUrl: undefined }),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 503 });
  });

  it("enforces grading score bounds, Hindi/Unicode multiline feedback, and optimistic concurrency guard", async () => {
    const repo = makeRepo();
    const audit = vi.fn();
    const notificationDeps = createNotificationTestDeps().deps;

    // Schema requires score when status === 'graded'
    expect(
      gradeSubmissionSchema.safeParse({
        status: "graded",
        score: null,
        feedback: "Missing score",
      }).success
    ).toBe(false);

    // Schema accepts zero score and resubmission_requested without score
    expect(
      gradeSubmissionSchema.safeParse({
        status: "graded",
        score: 0,
        feedback: "Zero marks legitimate",
      }).success
    ).toBe(true);
    expect(
      gradeSubmissionSchema.safeParse({
        status: "resubmission_requested",
        score: null,
        feedback: "Please upload the complete PDF.",
      }).success
    ).toBe(true);

    // Service rejects negative and exceeding maxScore
    await expect(
      gradeSubmission(
        ownerInstructor,
        "sub-1",
        { status: "graded", score: -1, feedback: "Invalid" },
        meta,
        { repo, audit, notificationDeps }
      )
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      gradeSubmission(
        ownerInstructor,
        "sub-1",
        { status: "graded", score: 101, feedback: "Too high" },
        meta,
        { repo, audit, notificationDeps }
      )
    ).rejects.toMatchObject({ statusCode: 400 });

    // Legitimate zero score succeeds
    const zeroGraded = await gradeSubmission(
      ownerInstructor,
      "sub-1",
      {
        status: "graded",
        score: 0,
        feedback: "उत्तर अधूरा है।\nPlease review the rubric.",
        expectedSubmittedAt: "2026-12-20T10:00:00.000Z",
      },
      meta,
      { repo, audit, notificationDeps }
    );
    expect(zeroGraded.score).toBe(0);
    expect(zeroGraded.feedback).toBe("उत्तर अधूरा है।\nPlease review the rubric.");

    // Matching expectedSubmittedAt with different offset succeeds
    const offsetMatch = await gradeSubmission(
      ownerInstructor,
      "sub-1",
      {
        status: "graded",
        score: 100,
        feedback: "Excellent work!",
        expectedSubmittedAt: "2026-12-20T15:30:00+05:30",
      },
      meta,
      { repo, audit, notificationDeps }
    );
    expect(offsetMatch.score).toBe(100);

    // Stale expectedSubmittedAt returns 409 CONFLICT
    await expect(
      gradeSubmission(
        ownerInstructor,
        "sub-1",
        {
          status: "graded",
          score: 80,
          feedback: "Stale review attempt",
          expectedSubmittedAt: "2026-12-19T10:00:00.000Z",
        },
        meta,
        { repo, audit, notificationDeps }
      )
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });

    // Other instructor and student cannot list or grade submissions
    await expect(
      listAssignmentSubmissions(otherInstructor, "asg-1", { repo, audit, notificationDeps })
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      gradeSubmission(
        studentUser,
        "sub-1",
        { status: "graded", score: 100, feedback: "Self grade" },
        meta,
        { repo, audit, notificationDeps }
      )
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("supports the connected end-to-end journey: create -> submit -> list -> grade -> student view -> graded immutability", async () => {
    let storedAssignment: AssignmentDTO | null = null;
    let storedSubmission: SubmissionDTO | null = null;

    const repo = makeRepo({
      createAssignment: async (_courseId, createdBy, input) => {
        storedAssignment = makeAssignment({
          title: input.title,
          instructions: input.instructions,
          dueAt: input.dueAt ?? null,
          maxScore: input.maxScore,
          allowFileUpload: input.allowFileUpload,
          createdBy,
        });
        return storedAssignment;
      },
      getAssignmentById: async () => storedAssignment,
      getSubmission: async () => storedSubmission,
      getSubmissionById: async () => storedSubmission,
      listSubmissionsForAssignment: async () => (storedSubmission ? [storedSubmission] : []),
      upsertSubmission: async (params) => {
        storedSubmission = makeSubmission({
          submissionText: params.submissionText,
          fileStoragePath: params.fileStoragePath,
          submittedAt: params.submittedAt ?? "2026-12-20T10:00:00.000Z",
          status: "submitted",
        });
        return storedSubmission;
      },
      gradeSubmission: async (_id, params) => {
        storedSubmission = {
          ...storedSubmission!,
          status: params.status,
          score: params.score,
          feedback: params.feedback,
          gradedBy: params.gradedBy,
          gradedAt: "2026-12-21T12:00:00.000Z",
        };
        return storedSubmission;
      },
    });
    const deps = {
      repo,
      audit: vi.fn(),
      now: () => new Date("2026-12-20T10:00:00.000Z"),
      notificationDeps: createNotificationTestDeps().deps,
    };

    const created = await createAssignment(
      ownerInstructor,
      "course-1",
      {
        title: "Connected Lifecycle Task",
        instructions: "Submit your architecture diagram link.",
        dueAt: "2026-12-31T18:30:00.000Z",
        maxScore: 50,
        allowFileUpload: true,
      },
      meta,
      deps
    );
    expect(created.maxScore).toBe(50);

    const submitted = await submitAssignment(
      studentUser,
      created.id,
      { submissionText: "https://example.com/diagram" },
      meta,
      null,
      deps
    );
    expect(submitted.status).toBe("submitted");

    const listed = await listAssignmentSubmissions(ownerInstructor, created.id, deps);
    expect(listed).toHaveLength(1);

    const graded = await gradeSubmission(
      ownerInstructor,
      submitted.id,
      {
        status: "graded",
        score: 45,
        feedback: "बढ़िया काम! Well structured submission.",
        expectedSubmittedAt: submitted.submittedAt,
      },
      meta,
      deps
    );
    expect(graded.status).toBe("graded");
    expect(graded.score).toBe(45);

    const studentView = await getMyAssignmentSubmission(studentUser, created.id, deps);
    expect(studentView.submission).toMatchObject({
      status: "graded",
      score: 45,
      percentage: 90,
      feedback: "बढ़िया काम! Well structured submission.",
      canResubmit: false,
    });

    // Graded submission remains immutable
    await expect(
      submitAssignment(
        studentUser,
        created.id,
        { submissionText: "Trying to overwrite" },
        meta,
        null,
        deps
      )
    ).rejects.toMatchObject({ statusCode: 422 });
  });
});
