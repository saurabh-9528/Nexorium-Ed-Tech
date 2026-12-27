import { describe, expect, it, vi } from "vitest";
import {
  enrollInFreeCourse,
  markLessonComplete,
} from "@/modules/enrollments/services/enrollments.service";
import type { EnrollmentsRepository } from "@/modules/enrollments/repositories/enrollments.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type { EnrollmentDTO } from "@/modules/enrollments/types/enrollments.types";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

function makeStudent(id = "student-1"): AuthenticatedContext {
  return {
    userId: id,
    email: "student@nexorium.in",
    profile: {
      id,
      email: "student@nexorium.in",
      fullName: "Aarav",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: id, role: "student", collegeId: null }],
    activeRoles: ["student"],
    partnerCollegeId: null,
  };
}

const baseEnrollment: EnrollmentDTO = {
  id: "enr-1",
  studentId: "student-1",
  courseId: "course-1",
  status: "active",
  progressPercent: 0,
  enrolledAt: new Date().toISOString(),
  completedAt: null,
};

function makeRepo(overrides: Partial<EnrollmentsRepository> = {}): EnrollmentsRepository {
  return {
    getCourseGateInfo: async () => ({
      id: "course-1",
      status: "published",
      pricePaise: 0,
      requiresVerifiedStudent: true,
    }),
    getStudentVerificationStatus: async () => "verified",
    getEnrollment: async () => null,
    createEnrollment: async () => baseEnrollment,
    listStudentEnrollments: async () => [],
    isLessonInCourse: async () => true,
    markLessonCompleted: async () => {},
    countCourseProgress: async () => ({ totalLessons: 2, completedLessons: 2 }),
    updateEnrollmentProgress: async (_id, progressPercent, status, completedAt) => ({
      ...baseEnrollment,
      progressPercent,
      status,
      completedAt,
    }),
    ...overrides,
  };
}

describe("enrollments.service", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

  it("blocks unverified student when requires_verified_student is true", async () => {
    await expect(
      enrollInFreeCourse(makeStudent(), "course-1", meta, {
        repo: makeRepo({ getStudentVerificationStatus: async () => "pending_review" }),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("allows unverified student when requires_verified_student is false", async () => {
    const enrolled = await enrollInFreeCourse(makeStudent(), "course-1", meta, {
      repo: makeRepo({
        getCourseGateInfo: async () => ({
          id: "course-1",
          status: "published",
          pricePaise: 0,
          requiresVerifiedStudent: false,
        }),
        getStudentVerificationStatus: async () => "unverified",
      }),
      audit: vi.fn(),
      notificationDeps: createNotificationTestDeps().deps,
    });

    expect(enrolled.status).toBe("active");
  });

  it("rejects paid courses (pricePaise > 0) from free enrollment endpoint", async () => {
    await expect(
      enrollInFreeCourse(makeStudent(), "course-1", meta, {
        repo: makeRepo({
          getCourseGateInfo: async () => ({
            id: "course-1",
            status: "published",
            pricePaise: 49900,
            requiresVerifiedStudent: true,
          }),
        }),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 402, code: "PAYMENT_REQUIRED" });
  });

  it("recalculates progress and marks enrollment completed at 100%", async () => {
    const updated = await markLessonComplete("student-1", "course-1", "les-2", {
      repo: makeRepo({
        getEnrollment: async () => baseEnrollment,
        countCourseProgress: async () => ({ totalLessons: 4, completedLessons: 4 }),
      }),
      audit: vi.fn(),
    });

    expect(updated.progressPercent).toBe(100);
    expect(updated.status).toBe("completed");
    expect(updated.completedAt).not.toBeNull();
  });
});
