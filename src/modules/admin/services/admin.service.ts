import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import {
  defaultAdminRepository,
  type AdminRepository,
} from "@/modules/admin/repositories/admin.repository";
import type { ListAuditLogsQuery } from "@/modules/admin/schemas/admin.schema";

export interface AdminServiceDeps {
  repo: AdminRepository;
}

const defaultDeps: AdminServiceDeps = {
  repo: defaultAdminRepository,
};

export async function listAuditLogs(
  actor: AuthenticatedContext,
  filters: ListAuditLogsQuery,
  deps: AdminServiceDeps = defaultDeps
) {
  const isSuperAdmin = actor.activeRoles.includes("super_admin");
  const isPlatformAdmin = actor.activeRoles.includes("platform_admin");

  if (!isSuperAdmin && !isPlatformAdmin) {
    throw new ApiError(403, "FORBIDDEN", "Admin privileges required to view audit logs.");
  }

  return deps.repo.listAuditLogs(filters, !isSuperAdmin);
}

export async function getPlatformHealthOverview(
  actor: AuthenticatedContext,
  deps: AdminServiceDeps = defaultDeps
) {
  const isAdmin =
    actor.activeRoles.includes("super_admin") ||
    actor.activeRoles.includes("platform_admin");
  if (!isAdmin) {
    throw new ApiError(403, "FORBIDDEN", "Admin privileges required.");
  }
  return deps.repo.getPlatformHealthCounts();
}
