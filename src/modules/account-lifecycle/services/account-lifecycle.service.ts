import "server-only";
import crypto from "node:crypto";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import { getEmailProvider } from "@/shared/lib/email/resend.adapter";
import { getRateLimiter, type RateLimiter } from "@/shared/lib/rate-limit";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultAccountLifecycleRepository,
  type AccountLifecycleRepository,
} from "@/modules/account-lifecycle/repositories/account-lifecycle.repository";
import type {
  RecoverAccountInput,
  RequestDeletionInput,
  RequestRecoveryInput,
} from "@/modules/account-lifecycle/schemas/account-lifecycle.schema";

export const RECOVERY_WINDOW_HOURS = 30 * 24; // 720 hours UTC
export const RECOVERY_WINDOW_MS = RECOVERY_WINDOW_HOURS * 60 * 60 * 1000;
export const RECOVERY_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

export interface AccountLifecycleDeps {
  repo: AccountLifecycleRepository;
  rateLimiter: RateLimiter;
  audit: typeof writeAuditLog;
  now?: () => Date;
  dispatchRecoveryToken?: (params: {
    email: string;
    token: string;
    expiresAt: string;
    recoveryDeadline: string;
  }) => Promise<void>;
}

/**
 * Local Mailpit delivery is strictly development/test-only. Even if the env var
 * is accidentally configured in production, ignore it and use the configured
 * transactional email provider instead.
 */
export function resolveLocalMailpitHttpUrl(
  env: { NODE_ENV?: string; LOCAL_MAILPIT_HTTP_URL?: string } = process.env
): string | null {
  if (env.NODE_ENV === "production") {
    return null;
  }
  const mailpitUrl = env.LOCAL_MAILPIT_HTTP_URL?.trim();
  if (!mailpitUrl) {
    return null;
  }
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(mailpitUrl)
    ? mailpitUrl
    : null;
}

async function defaultDispatchRecoveryToken(params: {
  email: string;
  token: string;
  expiresAt: string;
  recoveryDeadline: string;
}): Promise<void> {
  const rawAppUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").trim();
  let appOrigin = "http://localhost:3000";
  try {
    appOrigin = new URL(rawAppUrl).origin;
  } catch {
    // Keep fallback origin
  }
  const recoveryUrl = `${appOrigin}/recover-account?token=${encodeURIComponent(params.token)}`;
  const subject = "Recover your Nexorium Ed Tech account";
  const text = [
    "We received a request to recover your deactivated Nexorium Ed Tech account.",
    "",
    `Restore your account before ${params.recoveryDeadline} using this one-time link (expires at ${params.expiresAt}):`,
    recoveryUrl,
    "",
    "If you did not request this, you can safely ignore this email.",
  ].join("\n");

  const mailpitUrl = resolveLocalMailpitHttpUrl();
  if (mailpitUrl) {
    const res = await fetch(`${mailpitUrl}/api/v1/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        From: { Email: process.env.EMAIL_FROM_ADDRESS ?? "noreply@nexorium.local", Name: "Nexorium Ed Tech" },
        To: [{ Email: params.email }],
        Subject: subject,
        Text: text,
      }),
    });
    if (!res.ok) {
      throw new Error("Local Mailpit recovery email delivery failed.");
    }
    return;
  }

  await getEmailProvider().sendEmail({
    to: params.email,
    subject,
    text,
  });
}

const defaultDeps: AccountLifecycleDeps = {
  repo: defaultAccountLifecycleRepository,
  rateLimiter: getRateLimiter(),
  audit: writeAuditLog,
  dispatchRecoveryToken: defaultDispatchRecoveryToken,
};

export function calculateRecoveryDeadline(requestedAt: Date): Date {
  return new Date(requestedAt.getTime() + RECOVERY_WINDOW_MS);
}

export function hashRecoveryToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export async function requestAccountDeletion(
  actor: AuthenticatedContext,
  input: RequestDeletionInput,
  meta: RequestMeta,
  deps: AccountLifecycleDeps = defaultDeps
) {
  const rl = await deps.rateLimiter.check(`account:deletion:${actor.userId}`, 5, 300);
  if (!rl.allowed) {
    throw new ApiError(429, "RATE_LIMITED", "Too many requests. Please try again later.");
  }

  if (input.confirmEmail.toLowerCase() !== actor.email.toLowerCase()) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Confirmation email does not match your account email."
    );
  }

  const profile = await deps.repo.getProfileStateById(actor.userId);
  if (!profile) {
    throw new ApiError(404, "NOT_FOUND", "Account profile not found.");
  }

  if (profile.accountStatus === "suspended" || !profile.isActive) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Suspended accounts cannot initiate self-service deletion. Contact support."
    );
  }

  if (profile.roles.includes("super_admin")) {
    const activeSuperAdmins = await deps.repo.countActiveSuperAdmins();
    if (activeSuperAdmins <= 1) {
      throw new ApiError(
        422,
        "UNPROCESSABLE_ENTITY",
        "Cannot deactivate the last active super_admin account."
      );
    }
  }

  const existing = await deps.repo.getActiveRequestByUserId(actor.userId);
  if (existing) {
    throw new ApiError(
      409,
      "CONFLICT",
      "An active account deletion request already exists."
    );
  }

  const now = (deps.now ?? (() => new Date()))();
  const requestedAt = now.toISOString();
  const recoveryDeadline = calculateRecoveryDeadline(now).toISOString();

  let request;
  try {
    request = await deps.repo.createDeletionRequest({
      userId: actor.userId,
      requestedAt,
      recoveryDeadline,
      reason: input.reason ?? null,
    });
  } catch (err) {
    if (err instanceof Error && err.message === "DUPLICATE_ACTIVE_REQUEST") {
      throw new ApiError(
        409,
        "CONFLICT",
        "An active account deletion request already exists."
      );
    }
    throw err;
  }

  // Fail-closed: deactivate + revoke sessions immediately before Auth ban.
  // If deactivation fails, cancel the just-created request so no orphaned
  // active request blocks the account's future deletion attempts.
  try {
    await deps.repo.markProfileDeactivated(actor.userId, requestedAt, requestedAt);
  } catch (err) {
    try {
      await deps.repo.markRequestStatus(request.id, "cancelled", {
        cancelledAt: requestedAt,
      });
    } catch {
      // Best-effort cancellation; preserve the original deactivation error.
    }
    throw err;
  }

  let authBanApplied = true;
  try {
    await deps.repo.setAuthBan(actor.userId, true);
  } catch {
    authBanApplied = false;
  }

  await deps.audit({
    actorId: actor.userId,
    actorRole: actor.activeRoles[0] ?? "student",
    action: "account.deletion.requested",
    targetType: "account_deletion_request",
    targetId: request.id,
    metadata: {
      recoveryDeadline,
      authBanApplied,
      revocationStatus: authBanApplied ? "succeeded" : "failed",
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  if (!authBanApplied) {
    throw new ApiError(
      502,
      "INTERNAL_ERROR",
      "Deletion request created and account deactivated, but Auth session ban failed. Please contact support."
    );
  }

  return request;
}

export async function getAccountDeletionStatus(
  actor: AuthenticatedContext,
  deps: AccountLifecycleDeps = defaultDeps
) {
  return deps.repo.getActiveRequestByUserId(actor.userId);
}

const GENERIC_RECOVERY_MESSAGE =
  "If an eligible deactivated account exists for that email address, recovery instructions have been issued.";

export async function requestAccountRecovery(
  input: RequestRecoveryInput,
  meta: RequestMeta,
  deps: AccountLifecycleDeps = defaultDeps
) {
  const rl = await deps.rateLimiter.check(
    `account:recovery:${meta.ipAddress ?? "unknown"}:${input.email.toLowerCase()}`,
    5,
    300
  );
  if (!rl.allowed) {
    throw new ApiError(429, "RATE_LIMITED", "Too many recovery attempts. Please try again later.");
  }

  const profile = await deps.repo.getProfileStateByEmail(input.email);
  if (!profile || profile.accountStatus === "suspended" || !profile.deactivatedAt) {
    return { message: GENERIC_RECOVERY_MESSAGE };
  }

  const activeReq = await deps.repo.getActiveRequestByUserId(profile.id);
  if (!activeReq || activeReq.status !== "pending_recovery") {
    return { message: GENERIC_RECOVERY_MESSAGE };
  }

  const now = (deps.now ?? (() => new Date()))();
  const deadlineMs = Date.parse(activeReq.recoveryDeadline);
  if (now.getTime() >= deadlineMs) {
    await deps.repo.markRequestStatus(activeReq.id, "awaiting_admin_review");
    await deps.audit({
      actorId: profile.id,
      actorRole: "system",
      action: "account.deletion.recovery_window_expired",
      targetType: "account_deletion_request",
      targetId: activeReq.id,
      metadata: { recoveryDeadline: activeReq.recoveryDeadline },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
    return { message: GENERIC_RECOVERY_MESSAGE };
  }

  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenHash = hashRecoveryToken(rawToken);
  const expiresAtMs = Math.min(now.getTime() + RECOVERY_TOKEN_TTL_MS, deadlineMs);
  const expiresAt = new Date(expiresAtMs).toISOString();

  await deps.repo.createRecoveryToken({
    requestId: activeReq.id,
    userId: profile.id,
    tokenHash,
    expiresAt,
  });

  if (deps.dispatchRecoveryToken) {
    await deps.dispatchRecoveryToken({
      email: profile.email,
      token: rawToken,
      expiresAt,
      recoveryDeadline: activeReq.recoveryDeadline,
    });
  }

  return { message: GENERIC_RECOVERY_MESSAGE };
}

async function setAuthBanBestEffort(
  repo: AccountLifecycleRepository,
  userId: string,
  banned: boolean
): Promise<void> {
  try {
    await repo.setAuthBan(userId, banned);
  } catch {
    // Never mask the primary recovery/auth error; the profile remains
    // deactivated or suspended so the account stays access-restricted.
  }
}

export async function recoverAccount(
  input: RecoverAccountInput,
  meta: RequestMeta,
  deps: AccountLifecycleDeps = defaultDeps
) {
  const rl = await deps.rateLimiter.check(
    `account:recover:${meta.ipAddress ?? "unknown"}`,
    10,
    300
  );
  if (!rl.allowed) {
    throw new ApiError(429, "RATE_LIMITED", "Too many recovery attempts. Please try again later.");
  }

  const tokenHash = hashRecoveryToken(input.token);
  const tokenRecord = await deps.repo.getRecoveryTokenByHash(tokenHash);
  if (!tokenRecord || tokenRecord.consumedAt) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid or already used recovery token.");
  }

  const now = (deps.now ?? (() => new Date()))();
  if (now.getTime() >= Date.parse(tokenRecord.expiresAt)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Recovery token has expired.");
  }

  const request = await deps.repo.getRequestById(tokenRecord.requestId);
  if (!request || request.status !== "pending_recovery") {
    throw new ApiError(409, "CONFLICT", "Account is no longer eligible for self-service recovery.");
  }

  if (now.getTime() >= Date.parse(request.recoveryDeadline)) {
    await deps.repo.markRequestStatus(request.id, "awaiting_admin_review");
    throw new ApiError(
      403,
      "FORBIDDEN",
      "The 30-day recovery period has expired. Please contact support."
    );
  }

  const profile = await deps.repo.getProfileStateById(tokenRecord.userId);
  if (!profile) {
    throw new ApiError(404, "NOT_FOUND", "Account profile not found.");
  }

  // Never allow self-service recovery to bypass administrative suspension.
  if (profile.accountStatus === "suspended" || !profile.isActive) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "This account is administratively suspended and cannot be recovered automatically."
    );
  }

  // Clear Auth ban FIRST so a transient Auth failure leaves the token
  // unconsumed and retryable while the account remains deactivated/restricted.
  try {
    await deps.repo.setAuthBan(profile.id, false);
  } catch {
    throw new ApiError(
      502,
      "INTERNAL_ERROR",
      "Unable to restore authentication access right now. Please try again."
    );
  }

  // Re-check immediately after the out-of-band Auth call to close the window
  // where an admin suspends the account between the pre-check and unban.
  const latestProfile = await deps.repo.getProfileStateById(profile.id);
  if (!latestProfile) {
    await setAuthBanBestEffort(deps.repo, profile.id, true);
    throw new ApiError(
      502,
      "INTERNAL_ERROR",
      "Unable to verify account state. Please try again."
    );
  }
  if (latestProfile.accountStatus === "suspended" || !latestProfile.isActive) {
    await setAuthBanBestEffort(deps.repo, profile.id, true);
    throw new ApiError(
      403,
      "FORBIDDEN",
      "This account is administratively suspended and cannot be recovered automatically."
    );
  }
  if (!latestProfile.deactivatedAt) {
    throw new ApiError(
      409,
      "CONFLICT",
      "Account is no longer eligible for self-service recovery."
    );
  }

  let consumed: boolean;
  try {
    consumed = await deps.repo.consumeRecoveryToken(
      tokenRecord.id,
      now.toISOString()
    );
  } catch {
    // Token not consumed; restore the Auth ban so a partial attempt fails
    // closed while leaving the account safely retryable.
    await setAuthBanBestEffort(deps.repo, profile.id, true);
    throw new ApiError(
      502,
      "INTERNAL_ERROR",
      "Unable to complete account recovery right now. Please try again."
    );
  }
  if (!consumed) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid or already used recovery token.");
  }

  let restored;
  try {
    restored = await deps.repo.markRequestStatus(request.id, "recovered", {
      recoveredAt: now.toISOString(),
    });
    // Preserve session_revoked_at so pre-deactivation sessions stay permanently invalid.
    await deps.repo.clearProfileDeactivated(profile.id);
  } catch {
    // Compensate a partial finalization so the same unconsumed token can be
    // retried after the transient DB failure is resolved.
    try {
      await deps.repo.markRequestStatus(request.id, "pending_recovery", {
        recoveredAt: null,
      });
    } catch {
      // Best-effort compensation; original failure is reported below.
    }
    try {
      await deps.repo.releaseRecoveryToken(tokenRecord.id, now.toISOString());
    } catch {
      // Best-effort compensation; original failure is reported below.
    }
    await setAuthBanBestEffort(deps.repo, profile.id, true);
    throw new ApiError(
      502,
      "INTERNAL_ERROR",
      "Unable to complete account recovery right now. Please try again."
    );
  }

  // Final admin-suspension check after finalization: if suspension won the
  // race, re-apply the Auth ban so the suspension is never left bypassed.
  const afterProfile = await deps.repo.getProfileStateById(profile.id);
  if (
    afterProfile &&
    (afterProfile.accountStatus === "suspended" || !afterProfile.isActive)
  ) {
    await setAuthBanBestEffort(deps.repo, profile.id, true);
    throw new ApiError(
      403,
      "FORBIDDEN",
      "This account is administratively suspended and cannot be recovered automatically."
    );
  }

  await deps.audit({
    actorId: profile.id,
    actorRole: profile.roles[0] ?? "student",
    action: "account.deletion.recovered",
    targetType: "account_deletion_request",
    targetId: restored.id,
    metadata: {
      recoveredAt: now.toISOString(),
      requiresFreshLogin: true,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    recovered: true,
    requestId: restored.id,
    requiresFreshLogin: true,
  };
}
