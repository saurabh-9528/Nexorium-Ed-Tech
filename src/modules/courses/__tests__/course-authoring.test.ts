import { describe, expect, it, vi } from "vitest";
import {
  addCourseLesson,
  addCourseModule,
  createCourse,
  getCourseDetailBySlug,
  updateCourse,
} from "@/modules/courses/services/courses.service";
import {
  createCourseSchema,
  createLessonSchema,
  createModuleSchema,
} from "@/modules/courses/schemas/courses.schema";
import type { CoursesRepository } from "@/modules/courses/repositories/courses.repository";
import type { CourseDTO } from "@/modules/courses/types/courses.types";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import { MuxVideoStreamingProvider } from "@/shared/lib/video/mux.adapter";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

const meta: RequestMeta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

function makeActor(
  id: string,
  role: "instructor" | "student" | "platform_admin"
): AuthenticatedContext {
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
    roles: [{ id: `r-${id}`, userId: id, role, collegeId: null }],
    activeRoles: [role],
    partnerCollegeId: null,
  };
}

function makeCourse(overrides: Partial<CourseDTO> = {}): CourseDTO {
  return {
    id: "course-1",
    title: "Distributed Systems",
    slug: "distributed-systems",
    subtitle: null,
    description: "Hands-on backend engineering course.",
    level: "intermediate",
    pricePaise: 0,
    requiresVerifiedStudent: false,
    status: "draft",
    instructorId: "inst-owner",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeRepo(overrides: Partial<CoursesRepository> = {}): CoursesRepository {
  return {
    listPublished: async () => ({ items: [makeCourse({ status: "published" })], total: 1 }),
    listByInstructor: async () => [makeCourse()],
    getById: async () => makeCourse(),
    getBySlug: async () => makeCourse(),
    getSyllabus: async () => ({ modules: [], lessons: [] }),
    hasActiveEnrollment: async () => false,
    createCourse: async (instructorId, input) =>
      makeCourse({
        instructorId,
        title: input.title,
        slug: input.slug,
        description: input.description,
        level: input.level,
        pricePaise: input.pricePaise,
        status: input.status,
      }),
    updateCourse: async (_id, input) =>
      makeCourse({
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      }),
    addModule: async (courseId, input) => ({
      id: "mod-1",
      courseId,
      title: input.title,
      sortOrder: input.sortOrder,
    }),
    getModuleById: async (id) => ({ id, courseId: "course-1" }),
    addLesson: async (moduleId, input) => ({
      id: "les-1",
      moduleId,
      title: input.title,
      contentType: input.contentType,
      markdownContent: input.markdownContent ?? null,
      muxPlaybackId: input.muxPlaybackId ?? null,
      isFreePreview: input.isFreePreview,
      durationSeconds: input.durationSeconds,
      sortOrder: input.sortOrder,
    }),
    ...overrides,
  };
}

describe("BUG-024 course authoring & curriculum management", () => {
  it("validates module and lesson schemas including Mux playback ID protection", () => {
    expect(createModuleSchema.safeParse({ title: "   ", sortOrder: 1 }).success).toBe(false);
    expect(createModuleSchema.safeParse({ title: "Valid Module", sortOrder: 0 }).success).toBe(false);
    expect(createModuleSchema.safeParse({ title: "Valid Module", sortOrder: 2 }).success).toBe(true);

    // Video lesson requires Mux playback ID
    expect(
      createLessonSchema.safeParse({
        title: "Video Without ID",
        contentType: "video",
        muxPlaybackId: "",
        sortOrder: 1,
      }).success
    ).toBe(false);

    // Reject signed URLs / tokens as permanent lesson content
    expect(
      createLessonSchema.safeParse({
        title: "Video With Signed URL",
        contentType: "video",
        muxPlaybackId: "https://stream.mux.com/abc.m3u8?token=secret",
        sortOrder: 1,
      }).success
    ).toBe(false);

    // Valid Mux playback ID accepted
    expect(
      createLessonSchema.safeParse({
        title: "Protected Video Lesson",
        contentType: "video",
        muxPlaybackId: "abc123def456",
        isFreePreview: false,
        durationSeconds: 300,
        sortOrder: 1,
      }).success
    ).toBe(true);

    // Article lesson does not require Mux playback ID
    expect(
      createLessonSchema.safeParse({
        title: "Architecture Reading",
        contentType: "article",
        markdownContent: "# Intro\nDetails here.",
        sortOrder: 2,
      }).success
    ).toBe(true);

    expect(
      createCourseSchema.safeParse({
        title: "Draft Course",
        slug: "draft-course",
        description: "Detailed course overview.",
        level: "beginner",
        pricePaise: 0,
      }).success
    ).toBe(true);
  });

  it("enforces ownership, role restrictions, and module-to-course relationship", async () => {
    const owner = makeActor("inst-owner", "instructor");
    const other = makeActor("inst-other", "instructor");
    const student = makeActor("student-1", "student");
    const admin = makeActor("admin-1", "platform_admin");
    const deps = {
      repo: makeRepo(),
      videoProvider: new MuxVideoStreamingProvider(),
      audit: vi.fn(),
    };

    // Student cannot create course
    await expect(
      createCourse(
        student,
        {
          title: "Unauthorized",
          slug: "unauthorized-course",
          description: "Should fail role check.",
          level: "beginner",
          pricePaise: 0,
          requiresVerifiedStudent: false,
          status: "draft",
        },
        meta,
        deps
      )
    ).rejects.toMatchObject({ statusCode: 403 });

    // Other instructor cannot add module or lesson
    await expect(
      addCourseModule(other, "course-1", { title: "Hijack", sortOrder: 1 }, deps)
    ).rejects.toMatchObject({ statusCode: 403 });

    await expect(
      addCourseLesson(
        other,
        "course-1",
        "mod-1",
        {
          title: "Hijack Lesson",
          contentType: "article",
          markdownContent: "bad",
          isFreePreview: false,
          durationSeconds: 0,
          sortOrder: 1,
        },
        deps
      )
    ).rejects.toMatchObject({ statusCode: 403 });

    // Admin can add module
    await expect(
      addCourseModule(admin, "course-1", { title: "Admin Module", sortOrder: 1 }, deps)
    ).resolves.toMatchObject({ title: "Admin Module" });

    // Rejects lesson whose module belongs to another course
    await expect(
      addCourseLesson(
        owner,
        "course-1",
        "mod-other",
        {
          title: "Cross-course Lesson",
          contentType: "article",
          markdownContent: "content",
          isFreePreview: false,
          durationSeconds: 0,
          sortOrder: 1,
        },
        {
          ...deps,
          repo: makeRepo({
            getModuleById: async () => ({ id: "mod-other", courseId: "course-2" }),
          }),
        }
      )
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("hides draft courses from students and exposes them to owning instructor & admin", async () => {
    const owner = makeActor("inst-owner", "instructor");
    const student = makeActor("student-1", "student");
    const admin = makeActor("admin-1", "platform_admin");
    const deps = {
      repo: makeRepo({ getBySlug: async () => makeCourse({ status: "draft" }) }),
      videoProvider: new MuxVideoStreamingProvider(),
      audit: vi.fn(),
    };

    await expect(getCourseDetailBySlug("distributed-systems", student, deps)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(getCourseDetailBySlug("distributed-systems", null, deps)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(getCourseDetailBySlug("distributed-systems", owner, deps)).resolves.toMatchObject({
      status: "draft",
    });
    await expect(getCourseDetailBySlug("distributed-systems", admin, deps)).resolves.toMatchObject({
      status: "draft",
    });
  });

  it("publishes draft course and preserves protected playback semantics on syllabus retrieval", async () => {
    const owner = makeActor("inst-owner", "instructor");
    const student = makeActor("student-1", "student");
    const repo = makeRepo({
      getBySlug: async () => makeCourse({ status: "published" }),
      getSyllabus: async () => ({
        modules: [{ id: "mod-1", courseId: "course-1", title: "Module 1", sortOrder: 1 }],
        lessons: [
          {
            id: "les-1",
            moduleId: "mod-1",
            title: "Protected Video",
            contentType: "video",
            markdownContent: null,
            muxPlaybackId: "play-secret",
            isFreePreview: false,
            durationSeconds: 180,
            sortOrder: 1,
          },
          {
            id: "les-2",
            moduleId: "mod-1",
            title: "Free Preview Article",
            contentType: "article",
            markdownContent: "Welcome notes",
            muxPlaybackId: null,
            isFreePreview: true,
            durationSeconds: 60,
            sortOrder: 2,
          },
        ],
      }),
    });
    const deps = {
      repo,
      videoProvider: new MuxVideoStreamingProvider(),
      audit: vi.fn(),
      notificationDeps: createNotificationTestDeps().deps,
    };

    const published = await updateCourse(owner, "course-1", { status: "published" }, meta, deps);
    expect(published.status).toBe("published");

    const studentView = await getCourseDetailBySlug("distributed-systems", student, deps);
    const lessons = studentView.modules[0]?.lessons ?? [];
    expect(lessons[0]).toMatchObject({
      title: "Protected Video",
      isLocked: true,
      playbackUrl: null,
      muxPlaybackId: null,
    });
    expect(lessons[1]).toMatchObject({
      title: "Free Preview Article",
      isLocked: false,
      markdownContent: "Welcome notes",
    });
  });
});
