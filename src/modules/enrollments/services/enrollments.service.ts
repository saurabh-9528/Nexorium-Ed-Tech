import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultEnrollmentsRepository,
  type EnrollmentsRepository,
} from "@/modules/enrollments/repositories/enrollments.repository";
import type { EnrollmentStatus } from "@/modules/enrollments/types/enrollments.types";

export interface EnrollmentsServiceDeps {
  repo: EnrollmentsRepository;
  audit: typeof writeAuditLog;
}

const defaultDeps: EnrollmentsServiceDeps = {
  repo: defaultEnrollmentsRepository,
  audit: writeAuditLog,
};

export async function enrollInFreeCourse(
  actor: AuthenticatedContext,
  courseId: string,
  meta: RequestMeta,
  deps: EnrollmentsServiceDeps = defaultDeps
) {
  if (!actor.activeRoles.includes("student")) {
    throw new ApiError(403, "FORBIDDEN", "Student role is required to enroll.");
  }

  const course = await deps.repo.getCourseGateInfo(courseId);
  if (!course || course.status !== "published") {
    throw new ApiError(404, "NOT_FOUND", "Published course not found.");
  }

  if (course.pricePaise > 0) {
    throw new ApiError(
      402,
      "PAYMENT_REQUIRED",
      "This is a paid course. Complete payment checkout to enroll."
    );
  }

  if (course.requiresVerifiedStudent) {
    const verificationStatus = await deps.repo.getStudentVerificationStatus(
      actor.userId
    );
    if (verificationStatus !== "verified") {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Student college verification is required before enrolling in this course."
      );
    }
  }

  const existing = await deps.repo.getEnrollment(actor.userId, courseId);
  if (existing && (existing.status === "active" || existing.status === "completed")) {
    return existing;
  }

  if (existing && existing.status === "revoked") {
    throw new ApiError(403, "FORBIDDEN", "Your enrollment for this course was revoked.");
  }

  const created = await deps.repo.createEnrollment(actor.userId, courseId);

  await deps.audit({
    actorId: actor.userId,
    actorRole: "student",
    action: "enrollments.free_course.enrolled",
    targetType: "enrollment",
    targetId: created.id,
    metadata: { courseId },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return created;
}

export async function getMyEnrollments(
  userId: string,
  deps: EnrollmentsServiceDeps = defaultDeps
) {
  return deps.repo.listStudentEnrollments(userId);
}

export async function markLessonComplete(
  userId: string,
  courseId: string,
  lessonId: string,
  deps: EnrollmentsServiceDeps = defaultDeps
) {
  const enrollment = await deps.repo.getEnrollment(userId, courseId);
  if (!enrollment || enrollment.status === "revoked") {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Active course enrollment is required to track lesson progress."
    );
  }

  const validLesson = await deps.repo.isLessonInCourse(courseId, lessonId);
  if (!validLesson) {
    throw new ApiError(404, "NOT_FOUND", "Lesson not found in this course.");
  }

  await deps.repo.markLessonCompleted(enrollment.id, lessonId);

  const { totalLessons, completedLessons } = await deps.repo.countCourseProgress(
    enrollment.id,
    courseId
  );

  const progressPercent =
    totalLessons > 0
      ? Math.min(100, Math.round((completedLessons / totalLessons) * 100))
      : 0;

  const nextStatus: EnrollmentStatus =
    progressPercent === 100 ? "completed" : "active";
  const completedAt =
    nextStatus === "completed"
      ? (enrollment.completedAt ?? new Date().toISOString())
      : null;

  return deps.repo.updateEnrollmentProgress(
    enrollment.id,
    progressPercent,
    nextStatus,
    completedAt
  );
}
