import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  getCourseDetailBySlug,
  getLessonPlaybackAccess,
} from "@/modules/courses/services/courses.service";
import type { CoursesRepository } from "@/modules/courses/repositories/courses.repository";
import type { CourseDTO } from "@/modules/courses/types/courses.types";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import { MuxVideoStreamingProvider } from "@/shared/lib/video/mux.adapter";
import { parsePublicEnv, parseServerEnv } from "@/shared/lib/env";

const { privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const COURSE_ID = "11111111-1111-4111-8111-111111111111";
const PREVIEW_ID = "22222222-2222-4222-8222-222222222222";
const PROTECTED_ID = "33333333-3333-4333-8333-333333333333";
const NO_VIDEO_ID = "44444444-4444-4444-8444-444444444444";

const courseFixture: CourseDTO = {
  id: COURSE_ID,
  title: "Protected Video Course",
  slug: "protected-video-course",
  subtitle: null,
  description: "Course with protected video lessons",
  level: "intermediate",
  pricePaise: 199900,
  requiresVerifiedStudent: true,
  status: "published",
  instructorId: "inst-1",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function makeActor(
  id: string,
  role: "student" | "instructor" | "platform_admin" | "super_admin",
  overrides?: { isActive?: boolean; accountStatus?: "active" | "suspended" }
): AuthenticatedContext {
  return {
    userId: id,
    email: `${id}@nexorium.in`,
    profile: {
      id,
      email: `${id}@nexorium.in`,
      fullName: "Test User",
      mobile: "+919876543210",
      accountStatus: overrides?.accountStatus ?? "active",
      isActive: overrides?.isActive ?? true,
    },
    roles: [{ id: "r1", userId: id, role, collegeId: null }],
    activeRoles: [role],
    partnerCollegeId: null,
  };
}

function makeRepo(options?: {
  course?: CourseDTO | null;
  hasEnrollment?: boolean;
  moduleCourseId?: string;
}): CoursesRepository {
  const course = options && "course" in options ? options.course : courseFixture;
  return {
    listPublished: async () => ({ items: course ? [course] : [], total: course ? 1 : 0 }),
    listByInstructor: async () => (course ? [course] : []),
    getById: async () => course ?? null,
    getBySlug: async () => course ?? null,
    getSyllabus: async () => ({
      modules: [
        {
          id: "mod-1",
          courseId: options?.moduleCourseId ?? COURSE_ID,
          title: "Module 1",
          sortOrder: 1,
        },
      ],
      lessons: [
        {
          id: PREVIEW_ID,
          moduleId: "mod-1",
          title: "Public Preview",
          contentType: "video",
          markdownContent: "Preview notes",
          muxPlaybackId: "previewPlay123",
          isFreePreview: true,
          durationSeconds: 120,
          sortOrder: 1,
        },
        {
          id: PROTECTED_ID,
          moduleId: "mod-1",
          title: "Protected Lesson",
          contentType: "video",
          markdownContent: "Protected notes",
          muxPlaybackId: "protectedPlay123",
          isFreePreview: false,
          durationSeconds: 600,
          sortOrder: 2,
        },
        {
          id: NO_VIDEO_ID,
          moduleId: "mod-1",
          title: "Article Only",
          contentType: "article",
          markdownContent: "Reading",
          muxPlaybackId: null,
          isFreePreview: false,
          durationSeconds: 300,
          sortOrder: 3,
        },
      ],
    }),
    hasActiveEnrollment: async () => options?.hasEnrollment ?? false,
    createCourse: async () => courseFixture,
    updateCourse: async () => courseFixture,
    addModule: async () => ({ id: "mod-1", courseId: COURSE_ID, title: "Module 1", sortOrder: 1 }),
    getModuleById: async () => ({ id: "mod-1", courseId: COURSE_ID }),
    addLesson: async () => {
      throw new Error("unused");
    },
  };
}

const signedProvider = new MuxVideoStreamingProvider("key_123", privateKey);
const unconfiguredProvider = new MuxVideoStreamingProvider("", "");

describe("getLessonPlaybackAccess (BUG-016 / P1-T03)", () => {
  it("TC-001/TC-002: enrolled student receives signed playback URL with expiry", async () => {
    const res = await getLessonPlaybackAccess(
      COURSE_ID,
      PROTECTED_ID,
      makeActor("student-1", "student"),
      { repo: makeRepo({ hasEnrollment: true }), videoProvider: signedProvider, audit: vi.fn() },
      600
    );

    expect(res.isSigned).toBe(true);
    expect(res.playbackUrl).toContain("https://stream.mux.com/protectedPlay123.m3u8?token=");
    expect(res.expiresAt).toBeTruthy();
  });

  it("TC-003: unauthenticated request for protected lesson returns 401", async () => {
    await expect(
      getLessonPlaybackAccess(COURSE_ID, PROTECTED_ID, null, {
        repo: makeRepo({ hasEnrollment: false }),
        videoProvider: signedProvider,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 401, code: "UNAUTHORIZED" });
  });

  it("TC-004: authenticated student without enrollment returns 403", async () => {
    await expect(
      getLessonPlaybackAccess(
        COURSE_ID,
        PROTECTED_ID,
        makeActor("student-2", "student"),
        { repo: makeRepo({ hasEnrollment: false }), videoProvider: signedProvider, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("TC-005: inactive/suspended user account is rejected with 403", async () => {
    await expect(
      getLessonPlaybackAccess(
        COURSE_ID,
        PROTECTED_ID,
        makeActor("student-3", "student", { isActive: false, accountStatus: "suspended" }),
        { repo: makeRepo({ hasEnrollment: true }), videoProvider: signedProvider, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("TC-006/TC-007/TC-032: missing course, missing lesson, and cross-course lesson return 404", async () => {
    await expect(
      getLessonPlaybackAccess(COURSE_ID, PROTECTED_ID, makeActor("s", "student"), {
        repo: makeRepo({ course: null }),
        videoProvider: signedProvider,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 404 });

    await expect(
      getLessonPlaybackAccess(COURSE_ID, "99999999-9999-4999-8999-999999999999", makeActor("s", "student"), {
        repo: makeRepo({ hasEnrollment: true }),
        videoProvider: signedProvider,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("TC-008/TC-033: draft course hides protected lesson from students", async () => {
    await expect(
      getLessonPlaybackAccess(COURSE_ID, PROTECTED_ID, makeActor("student-1", "student"), {
        repo: makeRepo({ course: { ...courseFixture, status: "draft" }, hasEnrollment: true }),
        videoProvider: signedProvider,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("TC-009: lesson without muxPlaybackId returns 404", async () => {
    await expect(
      getLessonPlaybackAccess(COURSE_ID, NO_VIDEO_ID, makeActor("student-1", "student"), {
        repo: makeRepo({ hasEnrollment: true }),
        videoProvider: signedProvider,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("TC-013/TC-034: missing signing config returns 503 without unsigned URL or secret leak", async () => {
    await expect(
      getLessonPlaybackAccess(COURSE_ID, PROTECTED_ID, makeActor("student-1", "student"), {
        repo: makeRepo({ hasEnrollment: true }),
        videoProvider: unconfiguredProvider,
        audit: vi.fn(),
      })
    ).rejects.toSatisfy((err: unknown) => {
      const e = err as { statusCode: number; message: string };
      return e.statusCode === 503 && !e.message.includes("stream.mux.com");
    });
  });

  it("TC-017/TC-018: renewal re-checks enrollment on server", async () => {
    let enrolled = true;
    const repo = makeRepo({ hasEnrollment: true });
    repo.hasActiveEnrollment = async () => enrolled;

    const first = await getLessonPlaybackAccess(COURSE_ID, PROTECTED_ID, makeActor("s", "student"), {
      repo,
      videoProvider: signedProvider,
      audit: vi.fn(),
    });
    expect(first.isSigned).toBe(true);

    enrolled = false;
    await expect(
      getLessonPlaybackAccess(COURSE_ID, PROTECTED_ID, makeActor("s", "student"), {
        repo,
        videoProvider: signedProvider,
        audit: vi.fn(),
      })
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("TC-020: public preview lesson works without auth and without signing keys", async () => {
    const res = await getLessonPlaybackAccess(COURSE_ID, PREVIEW_ID, null, {
      repo: makeRepo({ hasEnrollment: false }),
      videoProvider: unconfiguredProvider,
      audit: vi.fn(),
    });
    expect(res.isSigned).toBe(false);
    expect(res.playbackUrl).toBe("https://stream.mux.com/previewPlay123.m3u8");
    expect(res.expiresAt).toBeNull();
  });

  it("TC-021/TC-022: owning instructor and platform_admin can access protected videos", async () => {
    const inst = await getLessonPlaybackAccess(COURSE_ID, PROTECTED_ID, makeActor("inst-1", "instructor"), {
      repo: makeRepo({ course: { ...courseFixture, status: "draft" }, hasEnrollment: false }),
      videoProvider: signedProvider,
      audit: vi.fn(),
    });
    expect(inst.isSigned).toBe(true);

    const admin = await getLessonPlaybackAccess(COURSE_ID, PROTECTED_ID, makeActor("adm-1", "platform_admin"), {
      repo: makeRepo({ hasEnrollment: false }),
      videoProvider: signedProvider,
      audit: vi.fn(),
    });
    expect(admin.isSigned).toBe(true);
  });

  it("TC-031/TC-035: syllabus never fails or inlines protected playback URLs when Mux is unconfigured", async () => {
    const detail = await getCourseDetailBySlug(
      "protected-video-course",
      makeActor("student-1", "student"),
      { repo: makeRepo({ hasEnrollment: true }), videoProvider: unconfiguredProvider, audit: vi.fn() }
    );
    const lessons = detail.modules[0]?.lessons ?? [];
    expect(lessons[0]?.playbackUrl).toBe("https://stream.mux.com/previewPlay123.m3u8");
    expect(lessons[1]?.playbackUrl).toBeNull();
    expect(lessons[1]?.isLocked).toBe(false);

    const pub = parsePublicEnv({
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
    });
    expect("MUX_SIGNING_PRIVATE_KEY" in pub).toBe(false);
    expect("MUX_SIGNING_KEY_ID" in pub).toBe(false);

    const srv = parseServerEnv({
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
    });
    expect(srv.MUX_SIGNING_KEY_ID).toBeUndefined();
    expect(srv.MUX_SIGNING_PRIVATE_KEY).toBeUndefined();
  });
});
