import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import {
  buildSafeVerificationStoragePath,
  validateVerificationDocumentBuffer,
} from "@/shared/lib/file-validation";
import { getRateLimiter, type RateLimiter } from "@/shared/lib/rate-limit";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultCollegesRepository,
  type CollegesRepository,
} from "@/modules/colleges/repositories/colleges.repository";
import {
  defaultStudentsRepository,
  type StudentsRepository,
} from "@/modules/students/repositories/students.repository";
import type {
  ReviewStudentVerificationInput,
  StudentAcademicsInput,
} from "@/modules/students/schemas/students.schema";
import type {
  VerificationMethod,
  VerificationStatus,
} from "@/modules/students/types/students.types";
import {
  emitStudentVerificationDecisionEvent,
  emitStudentVerificationSubmittedEvent,
  type BusinessEventProducerDeps,
} from "@/modules/notifications/events";

export const MAX_RESUBMISSIONS = 3;

export interface StudentsServiceDeps {
  studentsRepo: StudentsRepository;
  collegesRepo: CollegesRepository;
  rateLimiter: RateLimiter;
  audit: typeof writeAuditLog;
  notificationDeps?: BusinessEventProducerDeps;
}

const defaultDeps: StudentsServiceDeps = {
  studentsRepo: defaultStudentsRepository,
  collegesRepo: defaultCollegesRepository,
  rateLimiter: getRateLimiter(),
  audit: writeAuditLog,
};

function matchesCollegeDomain(email: string, allowedDomains: string[]): boolean {
  const emailDomain = email.split("@")[1]?.toLowerCase();
  if (!emailDomain) return false;
  return allowedDomains.some((d) => d.toLowerCase() === emailDomain);
}

export async function getMyStudentProfile(
  userId: string,
  deps: StudentsServiceDeps = defaultDeps
) {
  return deps.studentsRepo.getByUserId(userId);
}

export async function saveStudentAcademics(
  userId: string,
  verifiedAccountEmail: string,
  input: StudentAcademicsInput,
  meta: RequestMeta,
  deps: StudentsServiceDeps = defaultDeps
) {
  const existing = await deps.studentsRepo.getByUserId(userId);
  if (existing?.verificationStatus === "verified") {
    throw new ApiError(
      422,
      "UNPROCESSABLE_ENTITY",
      "Verified academic profiles are locked. Contact support for corrections."
    );
  }

  let collegeNameSnapshot = input.collegeNameSnapshot ?? "";
  let resolvedUniversityName: string | null = input.universityName ?? null;
  let verificationStatus: VerificationStatus = "pending_review";
  let verificationMethod: VerificationMethod | null = null;
  let verifiedAt: string | null = null;

  if (
    input.registrationCategory === "partner_college" ||
    input.registrationCategory === "non_partner_college"
  ) {
    if (!input.collegeId) {
      throw new ApiError(400, "VALIDATION_ERROR", "collegeId is required.");
    }
    const college = await deps.collegesRepo.getCollegeById(input.collegeId);
    if (!college || !college.isActive) {
      throw new ApiError(404, "NOT_FOUND", "Selected college not found or inactive.");
    }

    if (input.registrationCategory === "partner_college" && !college.isPartner) {
      throw new ApiError(
        422,
        "UNPROCESSABLE_ENTITY",
        "Selected college is not a partner college. Choose non_partner_college instead."
      );
    }

    collegeNameSnapshot = college.name;

    // Derive/validate universityName using the trusted DB institution record.
    if (college.institutionCategory === "standalone") {
      resolvedUniversityName = college.universityName ?? null;
    } else {
      const candidateUniversity =
        input.universityName?.trim() || college.universityName?.trim() || "";
      if (candidateUniversity.length < 2) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "University name is required for affiliated colleges and universities."
        );
      }
      resolvedUniversityName = candidateUniversity;
    }

    if (input.registrationCategory === "partner_college") {
      // 1. Domain email match
      if (
        college.allowedEmailDomains.length > 0 &&
        matchesCollegeDomain(verifiedAccountEmail, college.allowedEmailDomains)
      ) {
        verificationStatus = "verified";
        verificationMethod = "domain_email";
        verifiedAt = new Date().toISOString();
      } else {
        // 2. Partner college approved student whitelist match
        const match = await deps.studentsRepo.findApprovedStudentMatch(
          college.id,
          input.rollNumber,
          verifiedAccountEmail
        );
        if (match) {
          await deps.studentsRepo.claimApprovedStudent(match.id, userId);
          verificationStatus = "verified";
          verificationMethod = "approved_list";
          verifiedAt = new Date().toISOString();
        } else {
          verificationStatus = "pending_review";
        }
      }
    } else {
      // Path B: Non-partner college is NEVER auto-verified
      verificationStatus = "pending_review";
    }
  } else {
    // Path C: Unlisted college
    if (!resolvedUniversityName || resolvedUniversityName.trim().length < 2) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "University name is required for unlisted college registration."
      );
    }
    verificationStatus = input.collegeAdditionRequestId ? "pending_review" : "unverified";
  }

  const saved = await deps.studentsRepo.upsertProfile({
    userId,
    collegeId: input.collegeId ?? null,
    collegeAdditionRequestId: input.collegeAdditionRequestId ?? null,
    registrationCategory: input.registrationCategory,
    state: input.state,
    district: input.district,
    universityName: resolvedUniversityName,
    collegeNameSnapshot,
    degree: input.degree,
    course: input.courseName,
    department: input.department,
    academicYear: input.academicYear,
    semester: input.semester,
    rollNumber: input.rollNumber,
    institutionalEmail: verifiedAccountEmail,
    verificationStatus,
    verificationMethod,
    verifiedBy: null,
    verifiedAt,
    rejectionReason: null,
  });

  await deps.audit({
    actorId: userId,
    actorRole: "student",
    action: "students.academics.saved",
    targetType: "student_profile",
    targetId: saved.id,
    metadata: {
      registrationCategory: input.registrationCategory,
      verificationStatus,
      verificationMethod,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  if (
    verificationStatus === "pending_review" &&
    existing?.verificationStatus !== "pending_review"
  ) {
    await emitStudentVerificationSubmittedEvent(
      {
        studentProfileId: saved.id,
        studentUserId: userId,
        collegeId: saved.collegeId,
        resubmissionCount: saved.resubmissionCount,
        kind: "initial",
      },
      deps.notificationDeps
    );
  }

  return saved;
}

export async function uploadStudentVerificationDoc(
  userId: string,
  fileBuffer: Buffer,
  declaredMimeType: string,
  meta: RequestMeta,
  deps: StudentsServiceDeps = defaultDeps
) {
  const rl = await deps.rateLimiter.check(`students:doc:${userId}`, 5, 900);
  if (!rl.allowed) {
    throw new ApiError(
      429,
      "RATE_LIMITED",
      "Too many document upload attempts. Please try again later."
    );
  }

  const profile = await deps.studentsRepo.getByUserId(userId);
  if (!profile) {
    throw new ApiError(
      404,
      "NOT_FOUND",
      "Save your academic profile before uploading a verification document."
    );
  }

  if (profile.verificationStatus === "verified") {
    throw new ApiError(
      422,
      "UNPROCESSABLE_ENTITY",
      "Your student profile is already verified."
    );
  }

  const validated = validateVerificationDocumentBuffer(fileBuffer, declaredMimeType);
  const storagePath = buildSafeVerificationStoragePath(userId, validated.extension);

  await deps.studentsRepo.uploadVerificationDocToStorage(
    storagePath,
    validated.buffer,
    validated.mimeType
  );

  const updated = await deps.studentsRepo.updateVerificationDocPath(
    userId,
    storagePath,
    "pending_review"
  );

  await deps.audit({
    actorId: userId,
    actorRole: "student",
    action: "students.verification_doc.uploaded",
    targetType: "student_profile",
    targetId: updated.id,
    metadata: { mimeType: validated.mimeType, sizeBytes: validated.sizeBytes },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  if (profile.verificationStatus !== "pending_review") {
    await emitStudentVerificationSubmittedEvent(
      {
        studentProfileId: updated.id,
        studentUserId: userId,
        collegeId: updated.collegeId,
        resubmissionCount: updated.resubmissionCount,
        kind: "document",
      },
      deps.notificationDeps
    );
  }

  return updated;
}

export async function resubmitStudentVerification(
  userId: string,
  verifiedAccountEmail: string,
  input: StudentAcademicsInput,
  meta: RequestMeta,
  deps: StudentsServiceDeps = defaultDeps
) {
  const existing = await deps.studentsRepo.getByUserId(userId);
  if (!existing) {
    throw new ApiError(404, "NOT_FOUND", "Student profile not found.");
  }

  if (existing.verificationStatus !== "rejected") {
    throw new ApiError(
      422,
      "UNPROCESSABLE_ENTITY",
      "Resubmission is only allowed when verification status is rejected."
    );
  }

  if (existing.resubmissionCount >= MAX_RESUBMISSIONS) {
    throw new ApiError(
      422,
      "UNPROCESSABLE_ENTITY",
      "Maximum resubmission limit (3) reached. Please contact support for manual escalation."
    );
  }

  const nextCount = existing.resubmissionCount + 1;
  const saved = await saveStudentAcademics(
    userId,
    verifiedAccountEmail,
    input,
    meta,
    deps
  );

  const updated = await deps.studentsRepo.upsertProfile({
    userId,
    collegeId: saved.collegeId,
    collegeAdditionRequestId: saved.collegeAdditionRequestId,
    registrationCategory: saved.registrationCategory,
    state: saved.state,
    district: saved.district,
    universityName: saved.universityName,
    collegeNameSnapshot: saved.collegeNameSnapshot,
    degree: saved.degree,
    course: saved.course,
    department: saved.department,
    academicYear: saved.academicYear,
    semester: saved.semester,
    rollNumber: saved.rollNumber,
    institutionalEmail: saved.institutionalEmail,
    verificationStatus:
      saved.verificationStatus === "verified" ? "verified" : "pending_review",
    verificationMethod: saved.verificationMethod,
    verifiedBy: saved.verifiedBy,
    verifiedAt: saved.verifiedAt,
    rejectionReason: null,
    resubmissionCount: nextCount,
  });

  await deps.audit({
    actorId: userId,
    actorRole: "student",
    action: "students.verification.resubmitted",
    targetType: "student_profile",
    targetId: updated.id,
    metadata: { resubmissionCount: nextCount },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  if (updated.verificationStatus === "pending_review") {
    await emitStudentVerificationSubmittedEvent(
      {
        studentProfileId: updated.id,
        studentUserId: userId,
        collegeId: updated.collegeId,
        resubmissionCount: nextCount,
        kind: "resubmission",
      },
      deps.notificationDeps
    );
  }

  return updated;
}

export async function listVerificationQueue(
  actor: AuthenticatedContext,
  status?: VerificationStatus,
  page = 1,
  limit = 20,
  deps: StudentsServiceDeps = defaultDeps
) {
  const isPlatformAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");

  if (isPlatformAdmin) {
    return deps.studentsRepo.listVerifications({ status, page, limit });
  }

  if (actor.activeRoles.includes("college_admin") && actor.partnerCollegeId) {
    return deps.studentsRepo.listVerifications({
      collegeId: actor.partnerCollegeId,
      status,
      page,
      limit,
    });
  }

  throw new ApiError(403, "FORBIDDEN", "Insufficient permissions to view verification queue.");
}

function assertCanReviewStudent(
  actor: AuthenticatedContext,
  studentCollegeId: string | null
): "super_admin" | "platform_admin" | "college_admin" {
  if (actor.activeRoles.includes("super_admin")) {
    return "super_admin";
  }
  if (actor.activeRoles.includes("platform_admin")) {
    return "platform_admin";
  }
  if (
    actor.activeRoles.includes("college_admin") &&
    actor.partnerCollegeId &&
    studentCollegeId === actor.partnerCollegeId
  ) {
    return "college_admin";
  }

  throw new ApiError(
    403,
    "FORBIDDEN",
    "You are not authorized to review verifications for this student's college."
  );
}

export async function reviewStudentVerification(
  actor: AuthenticatedContext,
  targetStudentUserId: string,
  input: ReviewStudentVerificationInput,
  meta: RequestMeta,
  deps: StudentsServiceDeps = defaultDeps
) {
  const student = await deps.studentsRepo.getByUserId(targetStudentUserId);
  if (!student) {
    throw new ApiError(404, "NOT_FOUND", "Student profile not found.");
  }

  const actorRole = assertCanReviewStudent(actor, student.collegeId);

  const updated = await deps.studentsRepo.updateVerificationDecision(
    targetStudentUserId,
    {
      verificationStatus: input.decision,
      verificationMethod:
        input.decision === "verified" ? "document_review" : student.verificationMethod,
      verifiedBy: actor.userId,
      verifiedAt: input.decision === "verified" ? new Date().toISOString() : null,
      rejectionReason:
        input.decision === "rejected" ? (input.rejectionReason ?? "Rejected") : null,
    }
  );

  await deps.audit({
    actorId: actor.userId,
    actorRole,
    action: `students.verification.${input.decision}`,
    targetType: "student_profile",
    targetId: updated.id,
    metadata: {
      targetStudentUserId,
      collegeId: student.collegeId,
      fromStatus: student.verificationStatus,
      toStatus: input.decision,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  if (student.verificationStatus !== input.decision) {
    await emitStudentVerificationDecisionEvent(
      {
        studentProfileId: updated.id,
        studentUserId: targetStudentUserId,
        decision: input.decision,
        resubmissionCount: updated.resubmissionCount,
        rejectionReason:
          input.decision === "rejected" ? (input.rejectionReason ?? "Rejected") : null,
      },
      deps.notificationDeps
    );
  }

  return updated;
}

export async function getVerificationDocSignedUrl(
  actor: AuthenticatedContext,
  targetStudentUserId: string,
  deps: StudentsServiceDeps = defaultDeps
): Promise<{ signedUrl: string; expiresInSeconds: number }> {
  const student = await deps.studentsRepo.getByUserId(targetStudentUserId);
  if (!student) {
    throw new ApiError(404, "NOT_FOUND", "Student profile not found.");
  }

  if (actor.userId !== targetStudentUserId) {
    assertCanReviewStudent(actor, student.collegeId);
  }

  if (!student.idProofStoragePath) {
    throw new ApiError(404, "NOT_FOUND", "No verification document uploaded.");
  }

  const expiresInSeconds = 300;
  const signedUrl = await deps.studentsRepo.createSignedDocUrl(
    student.idProofStoragePath,
    expiresInSeconds
  );

  return { signedUrl, expiresInSeconds };
}
