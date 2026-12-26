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
import type {
  AssignmentDTO,
  StudentAssignmentSubmissionResponse,
  StudentSubmissionViewDTO,
  SubmissionDTO,
  SubmissionFileAccessDTO,
} from "@/modules/assessments/types/assessments.types";

const SUBMISSION_STALE_CONFLICT_MESSAGE =
  "This submission has changed since you opened it. Please review the latest submission before grading.";

const SUBMISSION_ALREADY_GRADED_MESSAGE =
  "This submission has already been graded and cannot be overwritten.";

/**
 * Parses an ISO-8601 timestamp (including timezone offsets and up to
 * microsecond PostgreSQL precision) into UTC microseconds since Unix epoch.
 */
export function parseIsoToMicros(value: string): bigint | null {
  const match = value
    .trim()
    .match(
      /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:?\d{2})$/i
    );
  if (!match) {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? BigInt(ms) * BigInt(1000) : null;
  }
  const [, y, mo, d, h, mi, s, frac = "", tz] = match;
  const utcMs = Date.UTC(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(h),
    Number(mi),
    Number(s)
  );
  const microsFrac = BigInt(frac.padEnd(6, "0").slice(0, 6));
  let offsetMicros = BigInt(0);
  if (tz && tz.toUpperCase() !== "Z") {
    const sign = tz.startsWith("-") ? BigInt(-1) : BigInt(1);
    const cleaned = tz.slice(1).replace(":", "");
    const oh = BigInt(cleaned.slice(0, 2));
    const om = BigInt(cleaned.slice(2, 4));
    offsetMicros = sign * (oh * BigInt(3600) + om * BigInt(60)) * BigInt(1_000_000);
  }
  return BigInt(utcMs) * BigInt(1000) + microsFrac - offsetMicros;
}

export function areSubmissionTimestampsEqual(a: string, b: string): boolean {
  const ma = parseIsoToMicros(a);
  const mb = parseIsoToMicros(b);
  if (ma === null || mb === null) return false;
  return ma === mb;
}

const SUBMISSION_FILE_URL_TTL_SECONDS = 300;

function extractSafeFileName(storagePath: string | null): string | null {
  if (!storagePath) return null;
  const trimmed = storagePath.trim();
  if (!trimmed) return null;
  const parts = trimmed.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? null;
}

export function computeGradePercentage(
  score: number | null,
  maxScore: number
): number | null {
  if (score === null || score === undefined) return null;
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0) {
    return null;
  }
  return Math.round((score / maxScore) * 10000) / 100;
}

/**
 * Pure mapper converting persisted assignment + student's own submission
 * into a student-safe view DTO. Never exposes internal storage paths or
 * grader PII. Preserves legitimate zero scores (`0` !== `null`).
 */
export function toStudentSubmissionView(
  assignment: AssignmentDTO,
  submission: SubmissionDTO,
  nowMs: number = Date.now()
): StudentSubmissionViewDTO {
  const deadline = evaluateAssignmentDeadline(assignment.dueAt, nowMs);
  const score =
    submission.status === "submitted" && submission.score === null
      ? null
      : submission.score;

  return {
    id: submission.id,
    assignmentId: assignment.id,
    assignmentTitle: assignment.title,
    assignmentInstructions: assignment.instructions,
    dueAt: assignment.dueAt,
    maxScore: assignment.maxScore,
    status: submission.status,
    submissionText: submission.submissionText,
    hasFile: Boolean(submission.fileStoragePath),
    submittedFileName: extractSafeFileName(submission.fileStoragePath),
    score,
    percentage: computeGradePercentage(score, assignment.maxScore),
    feedback: submission.feedback,
    submittedAt: submission.submittedAt,
    gradedAt: submission.gradedAt,
    canResubmit: submission.status !== "graded" && deadline.canSubmit,
  };
}

import {
  ASSIGNMENT_DEADLINE_INVALID_MESSAGE,
  ASSIGNMENT_DEADLINE_PASSED_MESSAGE,
  evaluateAssignmentDeadline,
} from "@/modules/assessments/lib/deadline";
import {
  emitAssignmentGradedEvent,
  emitAssignmentPublishedEvent,
  emitAssignmentResubmissionRequestedEvent,
  emitAssignmentSubmittedEvent,
  type BusinessEventProducerDeps,
} from "@/modules/notifications/events";

export interface AssessmentsServiceDeps {
  repo: AssessmentsRepository;
  audit: typeof writeAuditLog;
  now?: () => Date;
  notificationDeps?: BusinessEventProducerDeps;
}

function assertDeadlineOpen(dueAt: string | null | undefined, nowMs: number): void {
  const evaluation = evaluateAssignmentDeadline(dueAt, nowMs);
  if (evaluation.state === "invalid") {
    throw new ApiError(500, "INTERNAL_ERROR", ASSIGNMENT_DEADLINE_INVALID_MESSAGE);
  }
  if (!evaluation.canSubmit) {
    throw new ApiError(422, "UNPROCESSABLE_ENTITY", ASSIGNMENT_DEADLINE_PASSED_MESSAGE);
  }
}

async function cleanupTempUpload(
  repo: AssessmentsRepository,
  storagePath: string | null
): Promise<void> {
  if (!storagePath || !repo.deleteSubmissionFile) return;
  try {
    await repo.deleteSubmissionFile(storagePath);
  } catch {
    console.warn("[ASSESSMENT_TEMP_UPLOAD_CLEANUP_FAILED]", { storagePath });
  }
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

  await emitAssignmentPublishedEvent(
    {
      assignmentId: created.id,
      courseId,
      assignmentTitle: created.title,
    },
    deps.notificationDeps
  );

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

  const getNowMs = () => (deps.now ? deps.now().getTime() : Date.now());
  // Authoritative pre-upload deadline check (also applies to resubmissions).
  assertDeadlineOpen(assignment.dueAt, getNowMs());

  if (!input.submissionText && !optionalFile) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Provide submission text or upload a file."
    );
  }

  let fileStoragePath = existing?.fileStoragePath ?? null;
  let uploadedTempPath: string | null = null;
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
    const newStoragePath = buildSafeSubmissionStoragePath(actor.userId, validated.extension);
    await deps.repo.uploadSubmissionFile(
      newStoragePath,
      validated.buffer,
      validated.mimeType
    );
    uploadedTempPath = newStoragePath;
    fileStoragePath = newStoragePath;
  }

  // Re-fetch and re-check authoritative deadline after upload in case the
  // deadline passed or was shortened during file upload.
  let submissionTimestampMs = getNowMs();
  if (uploadedTempPath) {
    const latestAssignment = await deps.repo.getAssignmentById(assignmentId);
    if (!latestAssignment) {
      await cleanupTempUpload(deps.repo, uploadedTempPath);
      throw new ApiError(404, "NOT_FOUND", "Assignment not found.");
    }
    submissionTimestampMs = getNowMs();
    try {
      assertDeadlineOpen(latestAssignment.dueAt, submissionTimestampMs);
    } catch (err) {
      await cleanupTempUpload(deps.repo, uploadedTempPath);
      throw err;
    }
  }

  let saved;
  try {
    saved = await deps.repo.upsertSubmission({
      assignmentId,
      studentId: actor.userId,
      submissionText: input.submissionText ?? null,
      fileStoragePath,
      submittedAt: new Date(submissionTimestampMs).toISOString(),
      existingSubmissionId: existing?.id ?? null,
    });
  } catch (err) {
    await cleanupTempUpload(deps.repo, uploadedTempPath);
    throw err;
  }

  if (!saved) {
    await cleanupTempUpload(deps.repo, uploadedTempPath);
    throw new ApiError(422, "UNPROCESSABLE_ENTITY", SUBMISSION_ALREADY_GRADED_MESSAGE);
  }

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

  const course = await deps.repo.getCourseOwnershipInfo(assignment.courseId);
  if (course) {
    await emitAssignmentSubmittedEvent(
      {
        submissionId: saved.id,
        assignmentId,
        instructorId: course.instructorId,
        assignmentTitle: assignment.title,
        submittedVersion: String(parseIsoToMicros(saved.submittedAt) ?? submissionTimestampMs),
      },
      deps.notificationDeps
    );
  }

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

  // Finalized grades remain immutable according to current business rules.
  if (submission.status === "graded") {
    throw new ApiError(409, "CONFLICT", SUBMISSION_ALREADY_GRADED_MESSAGE);
  }

  // Optimistic concurrency guard: compare full microsecond UTC timestamps
  // (handles equivalent offsets like +05:30 vs Z natively) and always pass
  // expectedSubmittedAt to the atomic conditional repository write.
  const expectedSubmittedAt = input.expectedSubmittedAt ?? submission.submittedAt;
  if (
    input.expectedSubmittedAt &&
    !areSubmissionTimestampsEqual(input.expectedSubmittedAt, submission.submittedAt)
  ) {
    throw new ApiError(409, "CONFLICT", SUBMISSION_STALE_CONFLICT_MESSAGE);
  }

  const graded = await deps.repo.gradeSubmission(submissionId, {
    status: input.status,
    score: input.score ?? null,
    feedback: input.feedback,
    gradedBy: actor.userId,
    expectedSubmittedAt,
  });

  if (!graded) {
    throw new ApiError(409, "CONFLICT", SUBMISSION_STALE_CONFLICT_MESSAGE);
  }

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

  if (input.status === "graded" && input.score !== undefined && input.score !== null) {
    await emitAssignmentGradedEvent(
      {
        submissionId,
        studentId: submission.studentId,
        assignmentTitle: assignment.title,
        score: input.score,
        maxScore: assignment.maxScore,
      },
      deps.notificationDeps
    );
  } else if (input.status === "resubmission_requested") {
    const version = String(
      parseIsoToMicros(graded.gradedAt ?? expectedSubmittedAt) ?? "v1"
    );
    await emitAssignmentResubmissionRequestedEvent(
      {
        submissionId,
        studentId: submission.studentId,
        assignmentTitle: assignment.title,
        decisionVersion: version,
      },
      deps.notificationDeps
    );
  }

  return graded;
}

/**
 * Returns the authenticated student's own latest submission for an assignment
 * (never accepts client-supplied studentId). Reuses shared P2-T01 deadline
 * evaluation and never exposes internal storage paths or grader PII.
 */
export async function getMyAssignmentSubmission(
  actor: AuthenticatedContext,
  assignmentId: string,
  deps: AssessmentsServiceDeps = defaultDeps
): Promise<StudentAssignmentSubmissionResponse> {
  if (!actor.activeRoles.includes("student")) {
    throw new ApiError(403, "FORBIDDEN", "Student role is required.");
  }

  const assignment = await deps.repo.getAssignmentById(assignmentId);
  if (!assignment) {
    throw new ApiError(404, "NOT_FOUND", "Assignment not found.");
  }

  const enrolled = await deps.repo.isStudentEnrolled(assignment.courseId, actor.userId);
  if (!enrolled) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Active or completed enrollment is required to view this assignment submission."
    );
  }

  const nowMs = deps.now ? deps.now().getTime() : Date.now();
  const submission = await deps.repo.getSubmission(assignmentId, actor.userId);
  const deadline = evaluateAssignmentDeadline(assignment.dueAt, nowMs);

  return {
    assignmentId: assignment.id,
    assignmentTitle: assignment.title,
    assignmentInstructions: assignment.instructions,
    dueAt: assignment.dueAt,
    maxScore: assignment.maxScore,
    allowFileUpload: assignment.allowFileUpload,
    submission: submission ? toStudentSubmissionView(assignment, submission, nowMs) : null,
    canSubmit: (!submission || submission.status !== "graded") && deadline.canSubmit,
  };
}

/**
 * Batched lookup of student-safe submission views for My Learning (avoids N+1).
 */
export async function listMySubmissionsForCourseAssignments(
  actor: AuthenticatedContext,
  courseId: string,
  assignments: AssignmentDTO[],
  deps: AssessmentsServiceDeps = defaultDeps
): Promise<Record<string, StudentSubmissionViewDTO>> {
  if (assignments.length === 0) return {};

  const enrolled = await deps.repo.isStudentEnrolled(courseId, actor.userId);
  if (!enrolled) {
    return {};
  }

  const assignmentIds = assignments.map((a) => a.id);
  const rows = deps.repo.listStudentSubmissionsForAssignments
    ? await deps.repo.listStudentSubmissionsForAssignments(assignmentIds, actor.userId)
    : [];

  const byAssignment = new Map(assignments.map((a) => [a.id, a]));
  const nowMs = deps.now ? deps.now().getTime() : Date.now();
  const result: Record<string, StudentSubmissionViewDTO> = {};

  for (const row of rows) {
    const assignment = byAssignment.get(row.assignmentId);
    if (!assignment) continue;
    result[row.assignmentId] = toStudentSubmissionView(assignment, row, nowMs);
  }

  return result;
}

/**
 * Issues a bounded temporary signed URL (300s) for the authenticated student's
 * own submitted file after re-validating enrollment and ownership.
 */
export async function getMySubmissionFileUrl(
  actor: AuthenticatedContext,
  assignmentId: string,
  deps: AssessmentsServiceDeps = defaultDeps
): Promise<SubmissionFileAccessDTO> {
  if (!actor.activeRoles.includes("student")) {
    throw new ApiError(403, "FORBIDDEN", "Student role is required.");
  }

  const assignment = await deps.repo.getAssignmentById(assignmentId);
  if (!assignment) {
    throw new ApiError(404, "NOT_FOUND", "Assignment not found.");
  }

  const enrolled = await deps.repo.isStudentEnrolled(assignment.courseId, actor.userId);
  if (!enrolled) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Active or completed enrollment is required to access submitted files."
    );
  }

  const submission = await deps.repo.getSubmission(assignmentId, actor.userId);
  if (!submission || !submission.fileStoragePath) {
    throw new ApiError(404, "NOT_FOUND", "No submitted file found for this assignment.");
  }

  if (!deps.repo.createSubmissionFileSignedUrl) {
    throw new ApiError(
      503,
      "INTERNAL_ERROR",
      "Submitted file access is temporarily unavailable."
    );
  }

  const signedUrl = await deps.repo.createSubmissionFileSignedUrl(
    submission.fileStoragePath,
    SUBMISSION_FILE_URL_TTL_SECONDS
  );
  if (!signedUrl) {
    throw new ApiError(
      404,
      "NOT_FOUND",
      "Submitted file is unavailable or could not be accessed."
    );
  }

  return {
    assignmentId: assignment.id,
    fileName: extractSafeFileName(submission.fileStoragePath) ?? "submission-file",
    url: signedUrl,
    expiresAt: new Date(
      (deps.now ? deps.now().getTime() : Date.now()) +
        SUBMISSION_FILE_URL_TTL_SECONDS * 1000
    ).toISOString(),
  };
}

/**
 * Issues a bounded temporary signed URL (300s) for an instructor, mentor, or
 * admin authorized for the submission's owning course.
 */
export async function getInstructorSubmissionFileUrl(
  actor: AuthenticatedContext,
  submissionId: string,
  deps: AssessmentsServiceDeps = defaultDeps
): Promise<SubmissionFileAccessDTO> {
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

  if (!submission.fileStoragePath) {
    throw new ApiError(404, "NOT_FOUND", "No submitted file found for this submission.");
  }

  if (!deps.repo.createSubmissionFileSignedUrl) {
    throw new ApiError(
      503,
      "INTERNAL_ERROR",
      "Submitted file access is temporarily unavailable."
    );
  }

  const signedUrl = await deps.repo.createSubmissionFileSignedUrl(
    submission.fileStoragePath,
    SUBMISSION_FILE_URL_TTL_SECONDS
  );
  if (!signedUrl) {
    throw new ApiError(
      404,
      "NOT_FOUND",
      "Submitted file is unavailable or could not be accessed."
    );
  }

  return {
    assignmentId: assignment.id,
    fileName: extractSafeFileName(submission.fileStoragePath) ?? "submission-file",
    url: signedUrl,
    expiresAt: new Date(
      (deps.now ? deps.now().getTime() : Date.now()) +
        SUBMISSION_FILE_URL_TTL_SECONDS * 1000
    ).toISOString(),
  };
}
