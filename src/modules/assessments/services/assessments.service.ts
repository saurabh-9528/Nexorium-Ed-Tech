import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import {
  buildSafeSubmissionStoragePath,
  validateAssignmentSubmissionBuffer,
} from "@/shared/lib/file-validation";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultAssessmentsRepository,
  type AssessmentsRepository,
} from "@/modules/assessments/repositories/assessments.repository";
import type {
  CreateAssignmentInput,
  GradeSubmissionInput,
  SubmitAssignmentInput,
} from "@/modules/assessments/schemas/assessments.schema";

export interface AssessmentsServiceDeps {
  repo: AssessmentsRepository;
  audit: typeof writeAuditLog;
}

const defaultDeps: AssessmentsServiceDeps = {
  repo: defaultAssessmentsRepository,
  audit: writeAuditLog,
};

function assertCourseStaffAccess(
  actor: AuthenticatedContext,
  courseInstructorId: string,
  allowMentor = false
): void {
  const isAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  const isOwningInstructor =
    actor.activeRoles.includes("instructor") && courseInstructorId === actor.userId;
  const isMentor = allowMentor && actor.activeRoles.includes("mentor");

  if (!isAdmin && !isOwningInstructor && !isMentor) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "You do not have permission to manage assessments for this course."
    );
  }
}

export async function createAssignment(
  actor: AuthenticatedContext,
  courseId: string,
  input: CreateAssignmentInput,
  meta: RequestMeta,
  deps: AssessmentsServiceDeps = defaultDeps
) {
  const course = await deps.repo.getCourseOwnershipInfo(courseId);
  if (!course) {
    throw new ApiError(404, "NOT_FOUND", "Course not found.");
  }
  assertCourseStaffAccess(actor, course.instructorId, false);

  const created = await deps.repo.createAssignment(courseId, actor.userId, input);

  await deps.audit({
    actorId: actor.userId,
    actorRole: actor.activeRoles[0] ?? "instructor",
    action: "assessment.assignment.created",
    targetType: "assignment",
    targetId: created.id,
    metadata: { courseId, maxScore: created.maxScore },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return created;
}

export async function listCourseAssignments(
  actor: AuthenticatedContext,
  courseId: string,
  deps: AssessmentsServiceDeps = defaultDeps
) {
  const course = await deps.repo.getCourseOwnershipInfo(courseId);
  if (!course) {
    throw new ApiError(404, "NOT_FOUND", "Course not found.");
  }

  const isStaff =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin") ||
    (actor.activeRoles.includes("instructor") && course.instructorId === actor.userId);

  if (!isStaff) {
    const enrolled = await deps.repo.isStudentEnrolled(courseId, actor.userId);
    if (!enrolled) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Active course enrollment is required to view assignments."
      );
    }
  }

  return deps.repo.listCourseAssignments(courseId);
}

export async function submitAssignment(
  actor: AuthenticatedContext,
  assignmentId: string,
  input: SubmitAssignmentInput,
  meta: RequestMeta,
  optionalFile?: { buffer: Buffer; mimeType: string } | null,
  deps: AssessmentsServiceDeps = defaultDeps
) {
  const assignment = await deps.repo.getAssignmentById(assignmentId);
  if (!assignment) {
    throw new ApiError(404, "NOT_FOUND", "Assignment not found.");
  }

  const enrolled = await deps.repo.isStudentEnrolled(assignment.courseId, actor.userId);
  if (!enrolled) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Active course enrollment is required to submit this assignment."
    );
  }

  const existing = await deps.repo.getSubmission(assignmentId, actor.userId);
  if (existing && existing.status === "graded") {
    throw new ApiError(
      422,
      "UNPROCESSABLE_ENTITY",
      "This submission has already been graded and cannot be overwritten."
    );
  }

  if (!input.submissionText && !optionalFile) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Provide submission text or upload a file."
    );
  }

  let fileStoragePath = existing?.fileStoragePath ?? null;
  if (optionalFile) {
    if (!assignment.allowFileUpload) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "File uploads are disabled for this assignment."
      );
    }
    const validated = validateAssignmentSubmissionBuffer(
      optionalFile.buffer,
      optionalFile.mimeType
    );
    fileStoragePath = buildSafeSubmissionStoragePath(actor.userId, validated.extension);
    await deps.repo.uploadSubmissionFile(
      fileStoragePath,
      validated.buffer,
      validated.mimeType
    );
  }

  const saved = await deps.repo.upsertSubmission({
    assignmentId,
    studentId: actor.userId,
    submissionText: input.submissionText ?? null,
    fileStoragePath,
  });

  await deps.audit({
    actorId: actor.userId,
    actorRole: "student",
    action: "assessment.submission.created",
    targetType: "submission",
    targetId: saved.id,
    metadata: { assignmentId, hasFile: Boolean(fileStoragePath) },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return saved;
}

export async function listAssignmentSubmissions(
  actor: AuthenticatedContext,
  assignmentId: string,
  deps: AssessmentsServiceDeps = defaultDeps
) {
  const assignment = await deps.repo.getAssignmentById(assignmentId);
  if (!assignment) {
    throw new ApiError(404, "NOT_FOUND", "Assignment not found.");
  }

  const course = await deps.repo.getCourseOwnershipInfo(assignment.courseId);
  if (!course) {
    throw new ApiError(404, "NOT_FOUND", "Course not found.");
  }

  assertCourseStaffAccess(actor, course.instructorId, true);
  return deps.repo.listSubmissionsForAssignment(assignmentId);
}

export async function gradeSubmission(
  actor: AuthenticatedContext,
  submissionId: string,
  input: GradeSubmissionInput,
  meta: RequestMeta,
  deps: AssessmentsServiceDeps = defaultDeps
) {
  const submission = await deps.repo.getSubmissionById(submissionId);
  if (!submission) {
    throw new ApiError(404, "NOT_FOUND", "Submission not found.");
  }

  const assignment = await deps.repo.getAssignmentById(submission.assignmentId);
  if (!assignment) {
    throw new ApiError(404, "NOT_FOUND", "Assignment not found.");
  }

  const course = await deps.repo.getCourseOwnershipInfo(assignment.courseId);
  if (!course) {
    throw new ApiError(404, "NOT_FOUND", "Course not found.");
  }

  assertCourseStaffAccess(actor, course.instructorId, true);

  if (input.score !== undefined && input.score !== null) {
    if (input.score < 0 || input.score > assignment.maxScore) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        `Score must be between 0 and ${assignment.maxScore}.`
      );
    }
  }

  const graded = await deps.repo.gradeSubmission(submissionId, {
    status: input.status,
    score: input.score ?? null,
    feedback: input.feedback,
    gradedBy: actor.userId,
  });

  await deps.audit({
    actorId: actor.userId,
    actorRole: actor.activeRoles[0] ?? "instructor",
    action: "assessment.submission.graded",
    targetType: "submission",
    targetId: submissionId,
    metadata: {
      assignmentId: assignment.id,
      status: input.status,
      score: input.score ?? null,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return graded;
}
