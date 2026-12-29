import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { extractTrustedRequestMeta } from "@/shared/lib/request-meta";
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

export interface SessionUser {
  id: string;
  email?: string | null;
  sessionId?: string | null;
}

export interface AuthGuardDeps {
  getSessionUser: () => Promise<SessionUser | null>;
  repo: AuthRepository;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function extractSessionIdFromJwt(accessToken: string | undefined): string | null {
  if (!accessToken) {
    return null;
  }
  const parts = accessToken.split(".");
  if (parts.length !== 3 || !parts[1]) {
    return null;
  }
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8")
    ) as { session_id?: unknown };
    if (
      typeof payload.session_id === "string" &&
      UUID_PATTERN.test(payload.session_id)
    ) {
      return payload.session_id;
    }
    return null;
  } catch {
    return null;
  }
}

export function isSessionRevoked(
  sessionRevokedAt: string | null | undefined,
  sessionCreatedAt: string | null | undefined
): boolean {
  if (!sessionRevokedAt) {
    return false;
  }
  const revokedMs = Date.parse(sessionRevokedAt);
  if (Number.isNaN(revokedMs)) {
    return true;
  }
  if (!sessionCreatedAt) {
    return true;
  }
  const createdMs = Date.parse(sessionCreatedAt);
  if (Number.isNaN(createdMs)) {
    return true;
  }
  return createdMs <= revokedMs;
}

async function defaultGetSessionUser(): Promise<SessionUser | null> {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return null;
  }
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return {
    id: user.id,
    email: user.email ?? null,
    sessionId: extractSessionIdFromJwt(session?.access_token),
  };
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
      "Your account has been suspended. Please contact support for assistance."
    );
  }

  if (profile.deactivatedAt) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Your account is deactivated pending deletion. Recover your account before the 30-day deadline to restore access."
    );
  }

  if (profile.sessionRevokedAt) {
    if (!sessionUser.sessionId || !deps.repo.getSessionCreatedAt) {
      throw new ApiError(
        401,
        "UNAUTHORIZED",
        "Your session has been revoked. Please sign in again."
      );
    }
    const sessionCreatedAt = await deps.repo.getSessionCreatedAt(
      sessionUser.sessionId,
      sessionUser.id
    );
    if (isSessionRevoked(profile.sessionRevokedAt, sessionCreatedAt)) {
      throw new ApiError(
        401,
        "UNAUTHORIZED",
        "Your session has been revoked. Please sign in again."
      );
    }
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
  return extractTrustedRequestMeta(headers);
}
