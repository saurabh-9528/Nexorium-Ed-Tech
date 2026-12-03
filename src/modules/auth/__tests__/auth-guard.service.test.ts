import { describe, expect, it } from "vitest";
import { ApiError } from "@/shared/lib/api-response";
import { requireAuth, requireRole } from "@/modules/auth/services/auth-guard.service";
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
});
