import { describe, expect, it, vi } from "vitest";
import { formatPlaybackTime } from "@/modules/enrollments/components/LessonVideoPlayer";
import {
  getLessonPlaybackProgress,
  saveLessonPlaybackPosition,
} from "@/modules/enrollments/services/enrollments.service";
import type { EnrollmentsRepository } from "@/modules/enrollments/repositories/enrollments.repository";

function makeRepo(overrides: Partial<EnrollmentsRepository> = {}): EnrollmentsRepository {
  return {
    getCourseGateInfo: async () => null,
    getStudentVerificationStatus: async () => null,
    getEnrollment: async () => ({
      id: "enr-1",
      studentId: "stu-1",
      courseId: "course-1",
      status: "active",
      progressPercent: 0,
      enrolledAt: "2026-12-01T00:00:00.000Z",
      completedAt: null,
    }),
    createEnrollment: async () => {
      throw new Error("unused");
    },
    listStudentEnrollments: async () => [],
    isLessonInCourse: async () => true,
    markLessonCompleted: async () => {},
    getLessonProgress: async () => null,
    saveLessonPosition: async (enrollmentId, lessonId, positionSeconds) => ({
      enrollmentId,
      lessonId,
      lastPositionSeconds: positionSeconds,
      isCompleted: false,
      completedAt: null,
      updatedAt: "2026-12-26T10:00:00.000Z",
    }),
    countCourseProgress: async () => ({ totalLessons: 1, completedLessons: 0 }),
    updateEnrollmentProgress: async () => {
      throw new Error("unused");
    },
    ...overrides,
  };
}

describe("BUG-022 LessonVideoPlayer & durable progress service", () => {
  it("formats seconds cleanly into M:SS and H:MM:SS", () => {
    expect(formatPlaybackTime(0)).toBe("0:00");
    expect(formatPlaybackTime(5)).toBe("0:05");
    expect(formatPlaybackTime(59)).toBe("0:59");
    expect(formatPlaybackTime(60)).toBe("1:00");
    expect(formatPlaybackTime(125.9)).toBe("2:05");
    expect(formatPlaybackTime(3599)).toBe("59:59");
    expect(formatPlaybackTime(3661)).toBe("1:01:01");
  });

  it("handles negative, NaN, and Infinity values safely", () => {
    expect(formatPlaybackTime(-10)).toBe("0:00");
    expect(formatPlaybackTime(Number.NaN)).toBe("0:00");
    expect(formatPlaybackTime(Number.POSITIVE_INFINITY)).toBe("0:00");
  });

  it("validates enrollment, lesson membership, and finite non-negative positions", async () => {
    const deps = { repo: makeRepo(), audit: vi.fn() };

    const initial = await getLessonPlaybackProgress("stu-1", "course-1", "les-1", deps);
    expect(initial.lastPositionSeconds).toBe(0);
    expect(initial.isCompleted).toBe(false);

    const saved = await saveLessonPlaybackPosition("stu-1", "course-1", "les-1", 42.567, deps);
    expect(saved.lastPositionSeconds).toBe(42.57);
    expect(saved.isCompleted).toBe(false);

    await expect(
      saveLessonPlaybackPosition("stu-1", "course-1", "les-1", -1, deps)
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      saveLessonPlaybackPosition("stu-1", "course-1", "les-1", Number.NaN, deps)
    ).rejects.toMatchObject({ statusCode: 400 });

    await expect(
      saveLessonPlaybackPosition("stu-1", "course-1", "les-1", 10, {
        repo: makeRepo({ getEnrollment: async () => null }),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      getLessonPlaybackProgress("stu-1", "course-1", "wrong-lesson", {
        repo: makeRepo({ isLessonInCourse: async () => false }),
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
