import { describe, expect, it, vi } from "vitest";
import {
  getCourseDetailBySlug,
  updateCourse,
} from "@/modules/courses/services/courses.service";
import type { CoursesRepository } from "@/modules/courses/repositories/courses.repository";
import type { CourseDTO } from "@/modules/courses/types/courses.types";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import { MuxVideoStreamingProvider } from "@/shared/lib/video/mux.adapter";

const sampleCourse: CourseDTO = {
  id: "course-1",
  title: "TypeScript Systems",
  slug: "typescript-systems",
  subtitle: null,
  description: "Production TypeScript engineering",
  level: "intermediate",
  pricePaise: 0,
  requiresVerifiedStudent: true,
  status: "published",
  instructorId: "instructor-a",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function makeInstructor(id: string): AuthenticatedContext {
  return {
    userId: id,
    email: `${id}@nexorium.in`,
    profile: {
      id,
      email: `${id}@nexorium.in`,
      fullName: "Instructor",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: id, role: "instructor", collegeId: null }],
    activeRoles: ["instructor"],
    partnerCollegeId: null,
  };
}

function makeRepo(hasEnrollment = false): CoursesRepository {
  return {
    listPublished: async () => ({ items: [sampleCourse], total: 1 }),
    listByInstructor: async () => [sampleCourse],
    getById: async () => sampleCourse,
    getBySlug: async () => sampleCourse,
    getSyllabus: async () => ({
      modules: [{ id: "mod-1", courseId: "course-1", title: "Module 1", sortOrder: 1 }],
      lessons: [
        {
          id: "les-1",
          moduleId: "mod-1",
          title: "Free Preview",
          contentType: "video",
          markdownContent: "Preview text",
          muxPlaybackId: "play-preview",
          isFreePreview: true,
          durationSeconds: 120,
          sortOrder: 1,
        },
        {
          id: "les-2",
          moduleId: "mod-1",
          title: "Locked Lesson",
          contentType: "video",
          markdownContent: "Secret content",
          muxPlaybackId: "play-secret",
          isFreePreview: false,
          durationSeconds: 300,
          sortOrder: 2,
        },
      ],
    }),
    hasActiveEnrollment: async () => hasEnrollment,
    createCourse: async () => sampleCourse,
    updateCourse: async () => sampleCourse,
    addModule: async () => ({ id: "mod-1", courseId: "course-1", title: "Module 1", sortOrder: 1 }),
    getModuleById: async () => ({ id: "mod-1", courseId: "course-1" }),
    addLesson: async () => {
      throw new Error("unused");
    },
  };
}

describe("courses.service", () => {
  it("hides protected lesson content and playback URLs for non-enrolled viewers", async () => {
    const detail = await getCourseDetailBySlug("typescript-systems", null, {
      repo: makeRepo(false),
      videoProvider: new MuxVideoStreamingProvider(),
      audit: vi.fn(),
    });

    const lessons = detail.modules[0]?.lessons ?? [];
    expect(lessons[0]?.isLocked).toBe(false);
    expect(lessons[0]?.playbackUrl).toContain("play-preview");
    expect(lessons[1]?.isLocked).toBe(true);
    expect(lessons[1]?.markdownContent).toBeNull();
    expect(lessons[1]?.playbackUrl).toBeNull();
  });

  it("blocks Instructor B from updating Instructor A's course", async () => {
    await expect(
      updateCourse(
        makeInstructor("instructor-b"),
        "course-1",
        { title: "Hijacked Title" },
        { ipAddress: "127.0.0.1", userAgent: "vitest" },
        {
          repo: makeRepo(false),
          videoProvider: new MuxVideoStreamingProvider(),
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });
});
