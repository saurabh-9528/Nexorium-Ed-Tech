import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import {
  defaultAnalyticsRepository,
  type AnalyticsRepository,
} from "@/modules/analytics/repositories/analytics.repository";
import type { RoleScopedAnalyticsDTO } from "@/modules/analytics/types/analytics.types";

export interface AnalyticsServiceDeps {
  repo: AnalyticsRepository;
}

const defaultDeps: AnalyticsServiceDeps = {
  repo: defaultAnalyticsRepository,
};

export async function getStudentAnalytics(
  userId: string,
  deps: AnalyticsServiceDeps = defaultDeps
) {
  return deps.repo.getStudentAnalytics(userId);
}

export async function getCollegeAdminAnalytics(
  actor: AuthenticatedContext,
  requestedCollegeId?: string | null,
  deps: AnalyticsServiceDeps = defaultDeps
) {
  const isPlatformAdmin =
    actor.activeRoles.includes("super_admin") ||
    actor.activeRoles.includes("platform_admin");

  if (isPlatformAdmin) {
    if (!requestedCollegeId) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "collegeId is required for platform admin college analytics."
      );
    }
    return deps.repo.getCollegeAdminAnalytics(requestedCollegeId);
  }

  if (actor.activeRoles.includes("college_admin") && actor.partnerCollegeId) {
    if (requestedCollegeId && requestedCollegeId !== actor.partnerCollegeId) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "College admins cannot access analytics for another college."
      );
    }
    return deps.repo.getCollegeAdminAnalytics(actor.partnerCollegeId);
  }

  throw new ApiError(403, "FORBIDDEN", "Partner college admin privileges required.");
}

export async function getPlatformAnalytics(
  actor: AuthenticatedContext,
  deps: AnalyticsServiceDeps = defaultDeps
) {
  const isPlatformAdmin =
    actor.activeRoles.includes("super_admin") ||
    actor.activeRoles.includes("platform_admin");
  if (!isPlatformAdmin) {
    throw new ApiError(403, "FORBIDDEN", "Platform admin privileges required.");
  }
  return deps.repo.getPlatformAnalytics();
}

export async function getAnalyticsForActor(
  actor: AuthenticatedContext,
  requestedCollegeId?: string | null,
  deps: AnalyticsServiceDeps = defaultDeps
): Promise<RoleScopedAnalyticsDTO> {
  if (
    actor.activeRoles.includes("super_admin") ||
    actor.activeRoles.includes("platform_admin")
  ) {
    if (requestedCollegeId) {
      return getCollegeAdminAnalytics(actor, requestedCollegeId, deps);
    }
    return getPlatformAnalytics(actor, deps);
  }

  if (actor.activeRoles.includes("college_admin") && actor.partnerCollegeId) {
    return getCollegeAdminAnalytics(actor, requestedCollegeId, deps);
  }

  if (actor.activeRoles.includes("student")) {
    return getStudentAnalytics(actor.userId, deps);
  }

  throw new ApiError(
    403,
    "FORBIDDEN",
    "Role-scoped analytics are not available for this role."
  );
}
