import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import { getServerEnv } from "@/shared/lib/env";
import { getRateLimiter, type RateLimiter } from "@/shared/lib/rate-limit";
import { createSupabaseServerClient } from "@/shared/lib/supabase/server";
import {
  defaultAuthRepository,
  type AuthRepository,
} from "@/modules/auth/repositories/auth.repository";
import type {
  LoginInput,
  RecoverPasswordInput,
  RegisterInput,
  ResendVerificationInput,
  UpdatePasswordInput,
} from "@/modules/auth/schemas/auth.schema";
import type { RequestMeta } from "@/modules/auth/types/auth.types";
import {
  emitAccountWelcomeEvent,
  type BusinessEventProducerDeps,
} from "@/modules/notifications/events";

export interface AuthServiceDeps {
  rateLimiter: RateLimiter;
  repo: AuthRepository;
  audit: typeof writeAuditLog;
  notificationDeps?: BusinessEventProducerDeps;
}

const defaultDeps: AuthServiceDeps = {
  rateLimiter: getRateLimiter(),
  repo: defaultAuthRepository,
  audit: writeAuditLog,
};

async function enforceAuthRateLimit(
  rateLimiter: RateLimiter,
  scope: string,
  identifier: string,
  maxRequests: number,
  windowSeconds: number
): Promise<void> {
  const key = `auth:${scope}:${identifier.toLowerCase()}`;
  const result = await rateLimiter.check(key, maxRequests, windowSeconds);
  if (!result.allowed) {
    throw new ApiError(
      429,
      "RATE_LIMITED",
      "Too many authentication attempts. Please try again later."
    );
  }
}

export async function registerUser(
  input: RegisterInput,
  meta: RequestMeta,
  deps: AuthServiceDeps = defaultDeps
) {
  await enforceAuthRateLimit(
    deps.rateLimiter,
    "register",
    meta.ipAddress ?? input.email,
    5,
    60
  );

  const env = getServerEnv();
  const supabase = await createSupabaseServerClient();

  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: `${env.NEXT_PUBLIC_APP_URL}/auth/callback?next=/dashboard`,
      data: {
        full_name: input.fullName,
        mobile: input.mobile,
      },
    },
  });

  if (error) {
    if (error.message.toLowerCase().includes("already registered")) {
      throw new ApiError(
        409,
        "CONFLICT",
        "An account with this email already exists."
      );
    }
    throw new ApiError(400, "VALIDATION_ERROR", "Unable to complete registration.");
  }

  await deps.audit({
    actorId: data.user?.id ?? null,
    actorRole: "student",
    action: "auth.user.registered",
    targetType: "profile",
    targetId: data.user?.id ?? null,
    metadata: { emailConfirmed: Boolean(data.user?.email_confirmed_at) },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  if (data.user?.id) {
    await emitAccountWelcomeEvent(
      { userId: data.user.id, fullName: input.fullName },
      deps.notificationDeps
    );
  }

  return {
    userId: data.user?.id ?? null,
    requiresEmailVerification: !data.session,
  };
}

export async function loginUser(
  input: LoginInput,
  meta: RequestMeta,
  deps: AuthServiceDeps = defaultDeps
) {
  await enforceAuthRateLimit(
    deps.rateLimiter,
    "login",
    `${meta.ipAddress ?? "unknown"}:${input.email}`,
    10,
    60
  );

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  });

  if (error || !data.user) {
    throw new ApiError(401, "UNAUTHORIZED", "Invalid email or password.");
  }

  const profile = await deps.repo.getProfileById(data.user.id);
  if (profile && (profile.accountStatus === "suspended" || !profile.isActive)) {
    await supabase.auth.signOut();
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Your account has been suspended. Please contact support."
    );
  }

  const roles = await deps.repo.getRolesByUserId(data.user.id);

  await deps.audit({
    actorId: data.user.id,
    actorRole: roles[0]?.role ?? "student",
    action: "auth.user.login",
    targetType: "profile",
    targetId: data.user.id,
    metadata: { accountStatus: profile?.accountStatus ?? "pending" },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return {
    userId: data.user.id,
    email: data.user.email ?? input.email,
    accountStatus: profile?.accountStatus ?? "pending",
    roles: roles.map((r) => r.role),
  };
}

export async function logoutUser(meta: RequestMeta, deps: AuthServiceDeps = defaultDeps) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  await supabase.auth.signOut();

  if (user) {
    await deps.audit({
      actorId: user.id,
      actorRole: "authenticated",
      action: "auth.user.logout",
      targetType: "profile",
      targetId: user.id,
      metadata: {},
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });
  }

  return { loggedOut: true };
}

export async function requestPasswordRecovery(
  input: RecoverPasswordInput,
  meta: RequestMeta,
  deps: AuthServiceDeps = defaultDeps
) {
  await enforceAuthRateLimit(
    deps.rateLimiter,
    "recover",
    `${meta.ipAddress ?? "unknown"}:${input.email}`,
    5,
    300
  );

  const env = getServerEnv();
  const supabase = await createSupabaseServerClient();

  // Intentionally ignore whether email exists to prevent user enumeration.
  await supabase.auth.resetPasswordForEmail(input.email, {
    redirectTo: `${env.NEXT_PUBLIC_APP_URL}/auth/callback?next=/reset-password`,
  });

  return {
    message:
      "If an account exists for that email address, a password recovery link has been sent.",
  };
}

export async function resendVerificationEmail(
  input: ResendVerificationInput,
  meta: RequestMeta,
  deps: AuthServiceDeps = defaultDeps
) {
  await enforceAuthRateLimit(
    deps.rateLimiter,
    "resend",
    `${meta.ipAddress ?? "unknown"}:${input.email}`,
    5,
    300
  );

  const env = getServerEnv();
  const supabase = await createSupabaseServerClient();

  await supabase.auth.resend({
    type: "signup",
    email: input.email,
    options: {
      emailRedirectTo: `${env.NEXT_PUBLIC_APP_URL}/auth/callback?next=/dashboard`,
    },
  });

  return {
    message:
      "If an unverified account exists for that email address, a verification link has been sent.",
  };
}

export async function updatePassword(
  input: UpdatePasswordInput,
  meta: RequestMeta,
  deps: AuthServiceDeps = defaultDeps
) {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new ApiError(401, "UNAUTHORIZED", "Authentication required.");
  }

  const { error } = await supabase.auth.updateUser({
    password: input.password,
  });

  if (error) {
    throw new ApiError(400, "VALIDATION_ERROR", "Unable to update password.");
  }

  await deps.audit({
    actorId: user.id,
    actorRole: "authenticated",
    action: "auth.password.updated",
    targetType: "profile",
    targetId: user.id,
    metadata: {},
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return { updated: true };
}
