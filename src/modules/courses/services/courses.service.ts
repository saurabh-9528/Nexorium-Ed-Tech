import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import { getVideoStreamingProvider } from "@/shared/lib/video/mux.adapter";
import type { VideoStreamingProvider } from "@/shared/lib/video/types";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultCoursesRepository,
  type CoursesRepository,
} from "@/modules/courses/repositories/courses.repository";
import type {
  CreateCourseInput,
  CreateLessonInput,
  CreateModuleInput,
  ListCoursesQuery,
  UpdateCourseInput,
} from "@/modules/courses/schemas/courses.schema";
import type {
  CourseDetailDTO,
  CourseDTO,
  LessonDTO,
} from "@/modules/courses/types/courses.types";

export interface CoursesServiceDeps {
  repo: CoursesRepository;
  videoProvider: VideoStreamingProvider;
  audit: typeof writeAuditLog;
}

const defaultDeps: CoursesServiceDeps = {
  repo: defaultCoursesRepository,
  videoProvider: getVideoStreamingProvider(),
  audit: writeAuditLog,
};

function assertCourseOwnership(actor: AuthenticatedContext, course: CourseDTO): void {
  const isAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  const isOwningInstructor =
    actor.activeRoles.includes("instructor") && course.instructorId === actor.userId;

  if (!isAdmin && !isOwningInstructor) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "You do not have permission to manage this course."
    );
  }
}

export async function listPublishedCourses(
  filters: ListCoursesQuery,
  deps: CoursesServiceDeps = defaultDeps
) {
  return deps.repo.listPublished(filters);
}

export async function listInstructorCourses(
  instructorId: string,
  deps: CoursesServiceDeps = defaultDeps
) {
  return deps.repo.listByInstructor(instructorId);
}

export async function getCourseDetailBySlug(
  slug: string,
  viewer?: AuthenticatedContext | null,
  deps: CoursesServiceDeps = defaultDeps
): Promise<CourseDetailDTO> {
  const course = await deps.repo.getBySlug(slug);
  if (!course) {
    throw new ApiError(404, "NOT_FOUND", "Course not found.");
  }

  const isStaffViewer =
    viewer !== undefined &&
    viewer !== null &&
    (viewer.userId === course.instructorId ||
      viewer.activeRoles.includes("platform_admin") ||
      viewer.activeRoles.includes("super_admin"));

  if (course.status !== "published" && !isStaffViewer) {
    throw new ApiError(404, "NOT_FOUND", "Course not found.");
  }

  const hasEnrollment =
    viewer !== undefined && viewer !== null && !isStaffViewer
      ? await deps.repo.hasActiveEnrollment(course.id, viewer.userId)
      : false;

  const canAccessAllContent = isStaffViewer || hasEnrollment;
  const { modules, lessons } = await deps.repo.getSyllabus(course.id);

  const enrichedModules = modules.map((mod) => ({
    ...mod,
    lessons: lessons
      .filter((l) => l.moduleId === mod.id)
      .map((l): LessonDTO => {
        const unlocked = canAccessAllContent || l.isFreePreview;
        const playbackUrl =
          unlocked && l.muxPlaybackId
            ? deps.videoProvider.getPlaybackInfo(l.muxPlaybackId).hlsUrl
            : null;
        return {
          id: l.id,
          moduleId: l.moduleId,
          title: l.title,
          contentType: l.contentType,
          markdownContent: unlocked ? l.markdownContent : null,
          muxPlaybackId: unlocked ? l.muxPlaybackId : null,
          playbackUrl,
          isFreePreview: l.isFreePreview,
          durationSeconds: l.durationSeconds,
          sortOrder: l.sortOrder,
          isLocked: !unlocked,
        };
      }),
  }));

  return {
    ...course,
    modules: enrichedModules,
  };
}

export async function createCourse(
  actor: AuthenticatedContext,
  input: CreateCourseInput,
  meta: RequestMeta,
  deps: CoursesServiceDeps = defaultDeps
) {
  const canCreate =
    actor.activeRoles.includes("instructor") ||
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  if (!canCreate) {
    throw new ApiError(403, "FORBIDDEN", "Instructor or admin role required.");
  }

  const existing = await deps.repo.getBySlug(input.slug);
  if (existing) {
    throw new ApiError(409, "CONFLICT", "A course with this slug already exists.");
  }

  const created = await deps.repo.createCourse(actor.userId, input);

  await deps.audit({
    actorId: actor.userId,
    actorRole: actor.activeRoles[0] ?? "instructor",
    action: "courses.course.created",
    targetType: "course",
    targetId: created.id,
    metadata: { slug: created.slug, status: created.status },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return created;
}

export async function updateCourse(
  actor: AuthenticatedContext,
  courseId: string,
  input: UpdateCourseInput,
  meta: RequestMeta,
  deps: CoursesServiceDeps = defaultDeps
) {
  const course = await deps.repo.getById(courseId);
  if (!course) {
    throw new ApiError(404, "NOT_FOUND", "Course not found.");
  }
  assertCourseOwnership(actor, course);

  const updated = await deps.repo.updateCourse(courseId, input);

  await deps.audit({
    actorId: actor.userId,
    actorRole: actor.activeRoles[0] ?? "instructor",
    action: "courses.course.updated",
    targetType: "course",
    targetId: courseId,
    metadata: { updatedFields: Object.keys(input) },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return updated;
}

export async function addCourseModule(
  actor: AuthenticatedContext,
  courseId: string,
  input: CreateModuleInput,
  deps: CoursesServiceDeps = defaultDeps
) {
  const course = await deps.repo.getById(courseId);
  if (!course) {
    throw new ApiError(404, "NOT_FOUND", "Course not found.");
  }
  assertCourseOwnership(actor, course);
  return deps.repo.addModule(courseId, input);
}

export async function addCourseLesson(
  actor: AuthenticatedContext,
  courseId: string,
  moduleId: string,
  input: CreateLessonInput,
  deps: CoursesServiceDeps = defaultDeps
) {
  const course = await deps.repo.getById(courseId);
  if (!course) {
    throw new ApiError(404, "NOT_FOUND", "Course not found.");
  }
  assertCourseOwnership(actor, course);

  const mod = await deps.repo.getModuleById(moduleId);
  if (!mod || mod.courseId !== courseId) {
    throw new ApiError(404, "NOT_FOUND", "Module not found for this course.");
  }

  return deps.repo.addLesson(moduleId, input);
}
