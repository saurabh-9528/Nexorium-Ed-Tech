import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultAccountAnonymizationRepository,
  type AccountAnonymizationRepository,
} from "@/modules/account-lifecycle/repositories/account-anonymization.repository";
import type { RejectDeletionInput } from "@/modules/account-lifecycle/schemas/account-lifecycle.schema";

export interface AccountAnonymizationDeps {
  repo: AccountAnonymizationRepository;
  audit: typeof writeAuditLog;
  now?: () => Date;
}

const defaultDeps: AccountAnonymizationDeps = {
  repo: defaultAccountAnonymizationRepository,
  audit: writeAuditLog,
};

function assertPlatformOrSuperAdmin(actor: AuthenticatedContext): "super_admin" | "platform_admin" {
  if (actor.activeRoles.includes("super_admin")) return "super_admin";
  if (actor.activeRoles.includes("platform_admin")) return "platform_admin";
  throw new ApiError(403, "FORBIDDEN", "Administrator privileges required.");
}

export function buildAnonymizedEmail(userId: string): string {
  return `deleted+${userId}@anonymized.invalid`;
}

export async function listEligibleDeletionRequests(
  actor: AuthenticatedContext,
  page = 1,
  limit = 20,
  deps: AccountAnonymizationDeps = defaultDeps,
  filters?: { status?: string; query?: string }
) {
  assertPlatformOrSuperAdmin(actor);
  return deps.repo.listEligibleRequests(page, limit, filters);
}

export async function getDeletionRequestDetail(
  actor: AuthenticatedContext,
  requestId: string,
  deps: AccountAnonymizationDeps = defaultDeps
) {
  assertPlatformOrSuperAdmin(actor);
  const req = await deps.repo.getRequestById(requestId);
  if (!req) {
    throw new ApiError(404, "NOT_FOUND", "Deletion request not found.");
  }
  return req;
}

export async function rejectDeletionRequest(
  actor: AuthenticatedContext,
  requestId: string,
  input: RejectDeletionInput,
  meta: RequestMeta,
  deps: AccountAnonymizationDeps = defaultDeps
) {
  const actorRole = assertPlatformOrSuperAdmin(actor);
  const req = await deps.repo.getRequestById(requestId);
  if (!req) {
    throw new ApiError(404, "NOT_FOUND", "Deletion request not found.");
  }

  if (req.userId === actor.userId) {
    throw new ApiError(403, "FORBIDDEN", "You cannot reject your own deletion request.");
  }

  if (req.status === "approved_deleted" || req.status === "rejected" || req.status === "recovered") {
    throw new ApiError(409, "CONFLICT", "This deletion request can no longer be rejected.");
  }

  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const updated = await deps.repo.markRequestRejected(
    requestId,
    actor.userId,
    input.reason,
    nowIso
  );
  if (!updated) {
    throw new ApiError(
      409,
      "CONFLICT",
      "This deletion request is currently being processed or can no longer be rejected."
    );
  }

  await deps.audit({
    actorId: actor.userId,
    actorRole,
    action: "account.deletion.rejected",
    targetType: "account_deletion_request",
    targetId: requestId,
    metadata: { reason: input.reason, targetUserId: req.userId },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return updated;
}

export async function approveAndAnonymizeDeletionRequest(
  actor: AuthenticatedContext,
  requestId: string,
  meta: RequestMeta,
  deps: AccountAnonymizationDeps = defaultDeps
) {
  const actorRole = assertPlatformOrSuperAdmin(actor);
  const req = await deps.repo.getRequestById(requestId);
  if (!req) {
    throw new ApiError(404, "NOT_FOUND", "Deletion request not found.");
  }

  // Idempotent return if already completed AND email released; if durably completed
  // but email release previously failed, safely resume only Step 5.
  if (req.status === "approved_deleted" && req.processingStatus === "completed") {
    if (req.emailReleasedAt) {
      return req;
    }
    const nowIso = (deps.now ?? (() => new Date()))().toISOString();
    const anonymizedEmail = buildAnonymizedEmail(req.userId);
    try {
      await deps.repo.releaseAuthEmail(req.userId, anonymizedEmail);
      const released = await deps.repo.markEmailReleased(requestId, nowIso);
      await deps.audit({
        actorId: actor.userId,
        actorRole,
        action: "account.deletion.email_released",
        targetType: "account_deletion_request",
        targetId: requestId,
        metadata: { targetUserId: req.userId, resumed: true },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      return released;
    } catch (err) {
      const sanitizedError =
        err instanceof Error ? err.message.replace(/[\r\n]+/g, " ").slice(0, 200) : "Email release failed";
      await deps.audit({
        actorId: actor.userId,
        actorRole,
        action: "account.deletion.email_release_failed",
        targetType: "account_deletion_request",
        targetId: requestId,
        metadata: { targetUserId: req.userId, error: sanitizedError },
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new ApiError(
        502,
        "INTERNAL_ERROR",
        "Account anonymization is durably finalized, but email release failed. Safe to retry."
      );
    }
  }

  if (req.userId === actor.userId) {
    throw new ApiError(403, "FORBIDDEN", "Administrators cannot approve their own deletion request.");
  }

  if (req.status !== "pending_recovery" && req.status !== "awaiting_admin_review") {
    throw new ApiError(409, "CONFLICT", "Deletion request is not eligible for approval.");
  }

  const now = (deps.now ?? (() => new Date()))();
  if (now.getTime() < Date.parse(req.recoveryDeadline)) {
    throw new ApiError(
      409,
      "CONFLICT",
      "Cannot approve deletion before the 30-day recovery window has expired."
    );
  }

  const target = await deps.repo.getTargetUserSummary(req.userId);
  if (!target) {
    throw new ApiError(404, "NOT_FOUND", "Target user profile not found.");
  }

  if (target.roles.includes("super_admin")) {
    if (actorRole !== "super_admin") {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only a super_admin can approve deletion of another super_admin."
      );
    }
    const activeSuper = await deps.repo.countActiveSuperAdmins();
    if (activeSuper <= 1 && target.isActive && !target.anonymizedAt) {
      throw new ApiError(
        422,
        "UNPROCESSABLE_ENTITY",
        "Cannot delete the last active super_admin account."
      );
    }
  }

  const nowIso = now.toISOString();
  const locked = await deps.repo.acquireProcessingLock(requestId, actor.userId, nowIso);
  if (!locked) {
    throw new ApiError(
      409,
      "CONFLICT",
      "Deletion request is currently being processed or is no longer eligible."
    );
  }

  const anonymizedEmail = buildAnonymizedEmail(target.id);

  try {
    // Step 1: Private Storage cleanup (ID proof + resumes; resumable: skip if already cleaned)
    if (!locked.storageCleanedAt) {
      if (target.idProofStoragePath) {
        await deps.repo.deleteVerificationDocument(target.idProofStoragePath);
      }
      if (target.resumeStoragePaths.length > 0) {
        await deps.repo.deleteResumeDocuments(target.resumeStoragePaths);
      }
      await deps.repo.markStorageCleaned(requestId, nowIso);
    }

    // Step 2: Database PII anonymization (preserves UUID, certs, payments, audit logs)
    await deps.repo.anonymizeDatabaseRecords(target.id, anonymizedEmail, nowIso);

    // Step 3: Lock Auth user WITHOUT releasing the original email yet so Supabase Auth
    // continues blocking direct/app re-registration until durable completion.
    if (!locked.authAnonymizedAt) {
      await deps.repo.lockAuthUser(target.id);
      await deps.repo.markAuthAnonymized(requestId, nowIso);
    }

    // Step 4: Finalize durable processing state BEFORE releasing the original email
    await deps.repo.markProcessingCompleted(requestId, nowIso);

    // Step 5: Release the original email in Auth ONLY after durable completion
    await deps.repo.releaseAuthEmail(target.id, anonymizedEmail);
    const completed = await deps.repo.markEmailReleased(requestId, nowIso);

    await deps.audit({
      actorId: actor.userId,
      actorRole,
      action: "account.deletion.anonymized",
      targetType: "account_deletion_request",
      targetId: requestId,
      metadata: {
        targetUserId: target.id,
        storageCleaned: Boolean(target.idProofStoragePath),
        emailReleased: true,
        processingAttempts: completed.processingAttempts ?? 1,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return completed;
  } catch (err) {
    const sanitizedError =
      err instanceof Error ? err.message.replace(/[\r\n]+/g, " ").slice(0, 200) : "Processing failed";
    try {
      await deps.repo.markProcessingFailed(requestId, sanitizedError);
    } catch {
      // Best-effort failure state update; the stale processing lock remains
      // recoverable after 5 minutes and the original failure is still audited.
    }
    await deps.audit({
      actorId: actor.userId,
      actorRole,
      action: "account.deletion.anonymization_failed",
      targetType: "account_deletion_request",
      targetId: requestId,
      metadata: {
        targetUserId: target.id,
        error: sanitizedError,
      },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    throw new ApiError(
      502,
      "INTERNAL_ERROR",
      "Account anonymization encountered a partial failure. Original email has NOT been released; safe to retry."
    );
  }
}
