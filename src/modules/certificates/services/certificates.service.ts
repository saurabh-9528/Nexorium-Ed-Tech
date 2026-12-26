import "server-only";
import crypto from "node:crypto";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import { getRateLimiter, type RateLimiter } from "@/shared/lib/rate-limit";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultCertificatesRepository,
  type CertificatesRepository,
} from "@/modules/certificates/repositories/certificates.repository";
import {
  emitCertificateIssuedEvent,
  emitCertificateStatusChangedEvent,
  type BusinessEventProducerDeps,
} from "@/modules/notifications/events";

export interface CertificatesServiceDeps {
  repo: CertificatesRepository;
  rateLimiter: RateLimiter;
  audit: typeof writeAuditLog;
  notificationDeps?: BusinessEventProducerDeps;
}

const defaultDeps: CertificatesServiceDeps = {
  repo: defaultCertificatesRepository,
  rateLimiter: getRateLimiter(),
  audit: writeAuditLog,
};

function generateCertificateNumber(): string {
  const year = new Date().getUTCFullYear();
  const token = crypto.randomBytes(6).toString("hex").toUpperCase();
  return `NX-${year}-${token}`;
}

function generateVerificationCode(): string {
  return crypto.randomBytes(16).toString("hex");
}

export async function issueCourseCertificate(
  actor: AuthenticatedContext,
  targetStudentId: string,
  courseId: string,
  meta: RequestMeta,
  deps: CertificatesServiceDeps = defaultDeps
) {
  const course = await deps.repo.getCourseInfo(courseId);
  if (!course) {
    throw new ApiError(404, "NOT_FOUND", "Course not found.");
  }

  const isSelfClaim = actor.userId === targetStudentId;
  const isAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  const isCourseInstructor =
    actor.activeRoles.includes("instructor") && course.instructorId === actor.userId;

  if (!isSelfClaim && !isAdmin && !isCourseInstructor) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "You are not authorized to issue a certificate for this student."
    );
  }

  const enrollment = await deps.repo.getEnrollment(targetStudentId, courseId);
  if (
    !enrollment ||
    enrollment.status !== "completed" ||
    enrollment.progressPercent < 100
  ) {
    throw new ApiError(
      422,
      "UNPROCESSABLE_ENTITY",
      "Course must be 100% completed before issuing a certificate."
    );
  }

  if (course.requiresVerifiedStudent) {
    const verificationStatus =
      await deps.repo.getStudentVerificationStatus(targetStudentId);
    if (verificationStatus !== "verified") {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Student college verification is required before issuing a certificate."
      );
    }
  }

  const existing = await deps.repo.getExistingCertificate(targetStudentId, courseId);
  if (existing) {
    if (existing.status === "revoked") {
      throw new ApiError(
        422,
        "UNPROCESSABLE_ENTITY",
        "This certificate was revoked and cannot be re-issued."
      );
    }
    return existing;
  }

  let created = null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      created = await deps.repo.createCertificate({
        studentId: targetStudentId,
        courseId,
        enrollmentId: enrollment.id,
        certificateNumber: generateCertificateNumber(),
        verificationCode: generateVerificationCode(),
      });
      break;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : "";
      if (!msg.includes("unique") && !msg.includes("duplicate") && !msg.includes("23505")) {
        throw err;
      }
    }
  }
  if (!created) {
    throw lastError instanceof Error
      ? lastError
      : new Error("Failed to issue unique certificate number.");
  }

  await deps.audit({
    actorId: actor.userId,
    actorRole: isAdmin ? "admin" : isCourseInstructor ? "instructor" : "student",
    action: "certificate.issued",
    targetType: "certificate",
    targetId: created.id,
    metadata: {
      studentId: targetStudentId,
      courseId,
      certificateNumber: created.certificateNumber,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  await emitCertificateIssuedEvent(
    {
      certificateId: created.id,
      studentId: targetStudentId,
      courseId,
      certificateNumber: created.certificateNumber,
      verificationCode: created.verificationCode,
    },
    deps.notificationDeps
  );

  return created;
}

export async function revokeCertificate(
  actor: AuthenticatedContext,
  certificateId: string,
  reason: string,
  meta: RequestMeta,
  deps: CertificatesServiceDeps = defaultDeps
) {
  const isAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  if (!isAdmin) {
    throw new ApiError(403, "FORBIDDEN", "Admin privileges required to revoke certificates.");
  }

  const existing = await deps.repo.getCertificateById(certificateId);
  if (!existing) {
    throw new ApiError(404, "NOT_FOUND", "Certificate not found.");
  }

  if (existing.status === "revoked") {
    return existing;
  }

  const revoked = await deps.repo.revokeCertificate(certificateId, reason);

  await deps.audit({
    actorId: actor.userId,
    actorRole: actor.activeRoles.includes("super_admin")
      ? "super_admin"
      : "platform_admin",
    action: "certificate.revoked",
    targetType: "certificate",
    targetId: certificateId,
    metadata: { reason },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  await emitCertificateStatusChangedEvent(
    {
      certificateId,
      studentId: existing.studentId,
      certificateNumber: existing.certificateNumber,
      newStatus: "revoked",
    },
    deps.notificationDeps
  );

  return revoked;
}

function buildVerificationRateLimitKey(
  normalizedCode: string,
  ipAddress: string | null
): { key: string; limit: number } {
  if (ipAddress) {
    return {
      key: `certificates:verify:ip:${ipAddress}`,
      limit: 30,
    };
  }
  // When trusted client IP metadata is unavailable, scope the bucket by a
  // SHA-256 hash of the requested verification code so unrelated legitimate
  // visitors never exhaust one shared global bucket.
  const codeDigest = crypto
    .createHash("sha256")
    .update(normalizedCode)
    .digest("hex")
    .slice(0, 16);
  return {
    key: `certificates:verify:code:${codeDigest}`,
    limit: 60,
  };
}

export async function verifyCertificateByCode(
  verificationCode: string,
  ipAddress: string | null = null,
  deps: CertificatesServiceDeps = defaultDeps
) {
  const normalizedCode = verificationCode.trim();
  const { key, limit } = buildVerificationRateLimitKey(normalizedCode, ipAddress);
  const rl = await deps.rateLimiter.check(key, limit, 60);
  if (!rl.allowed) {
    throw new ApiError(
      429,
      "RATE_LIMITED",
      "Too many verification lookups. Please try again shortly."
    );
  }

  const record = await deps.repo.verifyPublicByCode(normalizedCode);
  if (!record) {
    throw new ApiError(404, "NOT_FOUND", "Certificate verification code not found.");
  }

  return record;
}

export async function getMyCertificates(
  userId: string,
  deps: CertificatesServiceDeps = defaultDeps
) {
  return deps.repo.listStudentCertificates(userId);
}
