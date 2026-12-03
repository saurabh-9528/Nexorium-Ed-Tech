import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import type {
  AccountStatus,
  AuthenticatedContext,
  RequestMeta,
} from "@/modules/auth/types/auth.types";
import {
  defaultUsersRepository,
  type UsersRepository,
} from "@/modules/users/repositories/users.repository";
import type {
  AdminAssignRoleInput,
  UpdateOwnProfileInput,
} from "@/modules/users/schemas/users.schema";

export interface UsersServiceDeps {
  repo: UsersRepository;
  audit: typeof writeAuditLog;
}

const defaultDeps: UsersServiceDeps = {
  repo: defaultUsersRepository,
  audit: writeAuditLog,
};

export async function getCurrentUserProfile(
  userId: string,
  deps: UsersServiceDeps = defaultDeps
) {
  const profile = await deps.repo.getProfileWithRoles(userId);
  if (!profile) {
    throw new ApiError(404, "NOT_FOUND", "User profile not found.");
  }
  return profile;
}

export async function updateOwnProfile(
  userId: string,
  input: UpdateOwnProfileInput,
  meta: RequestMeta,
  deps: UsersServiceDeps = defaultDeps
) {
  const updated = await deps.repo.updateOwnProfileFields(userId, {
    ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
    ...(input.mobile !== undefined ? { mobile: input.mobile } : {}),
  });

  if (!updated) {
    throw new ApiError(404, "NOT_FOUND", "User profile not found.");
  }

  await deps.audit({
    actorId: userId,
    actorRole: "self",
    action: "users.profile.updated",
    targetType: "profile",
    targetId: userId,
    metadata: {
      updatedFields: Object.keys(input),
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return updated;
}

export async function adminUpdateUserStatus(
  actor: AuthenticatedContext,
  targetUserId: string,
  status: AccountStatus,
  reason: string,
  meta: RequestMeta,
  deps: UsersServiceDeps = defaultDeps
) {
  const actorIsSuper = actor.activeRoles.includes("super_admin");
  const actorIsPlatform = actor.activeRoles.includes("platform_admin");

  if (!actorIsSuper && !actorIsPlatform) {
    throw new ApiError(403, "FORBIDDEN", "Insufficient permissions.");
  }

  const target = await deps.repo.getProfileWithRoles(targetUserId);
  if (!target) {
    throw new ApiError(404, "NOT_FOUND", "Target user not found.");
  }

  const targetIsSuper = target.roles.some((r) => r.role === "super_admin");
  if (targetIsSuper && !actorIsSuper) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only a super_admin can modify another super_admin account."
    );
  }

  const previousStatus = target.accountStatus;
  const updated = await deps.repo.updateUserAccountStatus(targetUserId, status);

  await deps.audit({
    actorId: actor.userId,
    actorRole: actorIsSuper ? "super_admin" : "platform_admin",
    action: "admin.user.status_updated",
    targetType: "profile",
    targetId: targetUserId,
    metadata: {
      fromStatus: previousStatus,
      toStatus: status,
      reason,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return updated;
}

export async function adminAssignRole(
  actor: AuthenticatedContext,
  targetUserId: string,
  input: AdminAssignRoleInput,
  meta: RequestMeta,
  deps: UsersServiceDeps = defaultDeps
) {
  if (!actor.activeRoles.includes("super_admin")) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only a super_admin can assign user roles."
    );
  }

  const target = await deps.repo.getProfileWithRoles(targetUserId);
  if (!target) {
    throw new ApiError(404, "NOT_FOUND", "Target user not found.");
  }

  let resolvedCollegeId: string | null = null;
  if (input.role === "college_admin") {
    if (!input.collegeId) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "collegeId is required when assigning college_admin."
      );
    }
    const college = await deps.repo.getCollegeById(input.collegeId);
    if (!college || !college.isActive) {
      throw new ApiError(404, "NOT_FOUND", "Target college not found or inactive.");
    }
    if (!college.isPartner) {
      throw new ApiError(
        422,
        "UNPROCESSABLE_ENTITY",
        "college_admin can only be assigned to a verified partner college (is_partner = true)."
      );
    }
    resolvedCollegeId = college.id;
  }

  const assigned = await deps.repo.assignRole(
    targetUserId,
    input.role,
    resolvedCollegeId,
    actor.userId
  );

  await deps.audit({
    actorId: actor.userId,
    actorRole: "super_admin",
    action: "admin.user.role_assigned",
    targetType: "user_role",
    targetId: assigned.id,
    metadata: {
      targetUserId,
      role: input.role,
      collegeId: resolvedCollegeId,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return assigned;
}
