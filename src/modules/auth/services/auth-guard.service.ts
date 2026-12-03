import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { createSupabaseServerClient } from "@/shared/lib/supabase/server";
import {
  defaultAuthRepository,
  type AuthRepository,
} from "@/modules/auth/repositories/auth.repository";
import type {
  AppRole,
  AuthenticatedContext,
  RequestMeta,
} from "@/modules/auth/types/auth.types";

export interface AuthGuardOptions {
  allowedRoles?: readonly AppRole[];
  requirePartnerCollegeAdmin?: boolean;
}

export interface AuthGuardDeps {
  getSessionUser: () => Promise<{ id: string; email?: string | null } | null>;
  repo: AuthRepository;
}

async function defaultGetSessionUser(): Promise<{ id: string; email?: string | null } | null> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return null;
  }
  return { id: user.id, email: user.email ?? null };
}

export async function requireAuth(
  options: AuthGuardOptions = {},
  deps: AuthGuardDeps = {
    getSessionUser: defaultGetSessionUser,
    repo: defaultAuthRepository,
  }
): Promise<AuthenticatedContext> {
  const sessionUser = await deps.getSessionUser();
  if (!sessionUser) {
    throw new ApiError(401, "UNAUTHORIZED", "Authentication required.");
  }

  const profile = await deps.repo.getProfileById(sessionUser.id);
  if (!profile) {
    throw new ApiError(401, "UNAUTHORIZED", "User profile not found.");
  }

  if (profile.accountStatus === "suspended" || !profile.isActive) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Your account has been suspended. Please contact support."
    );
  }

  const roles = await deps.repo.getRolesByUserId(sessionUser.id);
  const activeRoles = roles.map((r) => r.role);

  if (options.allowedRoles && options.allowedRoles.length > 0) {
    const hasAllowedRole = options.allowedRoles.some((allowed) =>
      activeRoles.includes(allowed)
    );
    if (!hasAllowedRole) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "You do not have permission to perform this action."
      );
    }
  }

  const collegeAdminAssignment = roles.find(
    (r) => r.role === "college_admin" && r.collegeId !== null
  );
  let partnerCollegeId: string | null = null;

  if (collegeAdminAssignment?.collegeId) {
    const isPartner = await deps.repo.isPartnerCollegeActive(
      collegeAdminAssignment.collegeId
    );
    if (isPartner) {
      partnerCollegeId = collegeAdminAssignment.collegeId;
    }
  }

  if (options.requirePartnerCollegeAdmin && !partnerCollegeId) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Partner college administrator privileges are required."
    );
  }

  return {
    userId: profile.id,
    email: profile.email,
    profile,
    roles,
    activeRoles,
    partnerCollegeId,
  };
}

export async function requireRole(
  allowedRoles: readonly AppRole[],
  options: Omit<AuthGuardOptions, "allowedRoles"> = {},
  deps?: AuthGuardDeps
): Promise<AuthenticatedContext> {
  return requireAuth({ ...options, allowedRoles }, deps);
}

export function extractRequestMeta(headers: Headers): RequestMeta {
  const forwardedFor = headers.get("x-forwarded-for");
  const ipAddress = forwardedFor
    ? (forwardedFor.split(",")[0]?.trim() ?? null)
    : headers.get("x-real-ip");
  const userAgent = headers.get("user-agent");
  return { ipAddress, userAgent };
}
