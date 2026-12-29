import { describe, expect, it } from "vitest";
import { ApiError } from "@/shared/lib/api-response";
import {
  extractSessionIdFromJwt,
  isSessionRevoked,
  requireAuth,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import type { AuthRepository } from "@/modules/auth/repositories/auth.repository";
import type { AuthUserProfile, UserRoleRecord } from "@/modules/auth/types/auth.types";

function makeRepo(
  profile: AuthUserProfile | null,
  roles: UserRoleRecord[],
  isPartner = false
): AuthRepository {
  return {
    getProfileById: async () => profile,
    getRolesByUserId: async () => roles,
    isPartnerCollegeActive: async () => isPartner,
  };
}

describe("auth-guard.service", () => {
  const activeProfile: AuthUserProfile = {
    id: "user-1",
    email: "student@nexorium.in",
    fullName: "Aarav Sharma",
    mobile: "+919876543210",
    accountStatus: "active",
    isActive: true,
  };

  it("throws 401 when unauthenticated", async () => {
    await expect(
      requireAuth({}, { getSessionUser: async () => null, repo: makeRepo(null, []) })
    ).rejects.toMatchObject({ statusCode: 401, code: "UNAUTHORIZED" });
  });

  it("throws 403 when account is suspended", async () => {
    const suspended: AuthUserProfile = {
      ...activeProfile,
      accountStatus: "suspended",
      isActive: false,
    };
    await expect(
      requireAuth(
        {},
        {
          getSessionUser: async () => ({ id: "user-1" }),
          repo: makeRepo(suspended, [{ id: "r1", userId: "user-1", role: "student", collegeId: null }]),
        }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("throws 403 when user lacks required role", async () => {
    await expect(
      requireRole(
        ["platform_admin", "super_admin"],
        {},
        {
          getSessionUser: async () => ({ id: "user-1" }),
          repo: makeRepo(activeProfile, [
            { id: "r1", userId: "user-1", role: "student", collegeId: null },
          ]),
        }
      )
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("blocks requirePartnerCollegeAdmin when college is not partner", async () => {
    await expect(
      requireAuth(
        { allowedRoles: ["college_admin"], requirePartnerCollegeAdmin: true },
        {
          getSessionUser: async () => ({ id: "user-1" }),
          repo: makeRepo(
            activeProfile,
            [{ id: "r1", userId: "user-1", role: "college_admin", collegeId: "col-1" }],
            false
          ),
        }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("resolves partnerCollegeId when college_admin belongs to active partner college", async () => {
    const ctx = await requireAuth(
      { allowedRoles: ["college_admin"], requirePartnerCollegeAdmin: true },
      {
        getSessionUser: async () => ({ id: "user-1" }),
        repo: makeRepo(
          activeProfile,
          [{ id: "r1", userId: "user-1", role: "college_admin", collegeId: "col-1" }],
          true
        ),
      }
    );

    expect(ctx.partnerCollegeId).toBe("col-1");
    expect(ctx.activeRoles).toContain("college_admin");
  });

  it("enforces per-session revocation so a fresh Device C login cannot revive Device A or B (P05C-04C)", async () => {
    const revokedAt = "2026-12-28T10:00:00.000Z";
    const reactivatedProfile: AuthUserProfile = {
      ...activeProfile,
      accountStatus: "active",
      isActive: true,
      sessionRevokedAt: revokedAt,
    };

    const sessionCreatedMap: Record<string, string> = {
      "11111111-1111-1111-1111-111111111111": "2026-12-28T09:50:00.000Z", // Device A
      "22222222-2222-2222-2222-222222222222": "2026-12-28T09:55:00.000Z", // Device B
      "33333333-3333-3333-3333-333333333333": "2026-12-28T10:05:00.000Z", // Device C
    };

    const repo: AuthRepository = {
      ...makeRepo(reactivatedProfile, [
        { id: "r1", userId: "user-1", role: "student", collegeId: null },
      ]),
      getSessionCreatedAt: async (sessionId) => sessionCreatedMap[sessionId] ?? null,
    };

    // Device C logs in fresh -> allowed
    const ctxC = await requireAuth(
      {},
      {
        getSessionUser: async () => ({
          id: "user-1",
          sessionId: "33333333-3333-3333-3333-333333333333",
        }),
        repo,
      }
    );
    expect(ctxC.userId).toBe("user-1");

    // Device A stays permanently unauthorized even after Device C logged in
    await expect(
      requireAuth(
        {},
        {
          getSessionUser: async () => ({
            id: "user-1",
            sessionId: "11111111-1111-1111-1111-111111111111",
          }),
          repo,
        }
      )
    ).rejects.toMatchObject({ statusCode: 401, code: "UNAUTHORIZED" });

    // Device B stays permanently unauthorized even after Device C logged in
    await expect(
      requireAuth(
        {},
        {
          getSessionUser: async () => ({
            id: "user-1",
            sessionId: "22222222-2222-2222-2222-222222222222",
          }),
          repo,
        }
      )
    ).rejects.toMatchObject({ statusCode: 401, code: "UNAUTHORIZED" });

    // Missing session_id fails closed
    await expect(
      requireAuth(
        {},
        { getSessionUser: async () => ({ id: "user-1", sessionId: null }), repo }
      )
    ).rejects.toMatchObject({ statusCode: 401, code: "UNAUTHORIZED" });

    // Boundary checks
    expect(isSessionRevoked(revokedAt, revokedAt)).toBe(true);
    expect(isSessionRevoked(revokedAt, null)).toBe(true);
    expect(isSessionRevoked(revokedAt, "2026-12-28T10:00:01.000Z")).toBe(false);

    // JWT session_id extraction helper
    const payload = Buffer.from(
      JSON.stringify({ session_id: "33333333-3333-3333-3333-333333333333" })
    ).toString("base64url");
    expect(extractSessionIdFromJwt(`hdr.${payload}.sig`)).toBe(
      "33333333-3333-3333-3333-333333333333"
    );
    expect(extractSessionIdFromJwt("invalid-token")).toBeNull();
  });
});
