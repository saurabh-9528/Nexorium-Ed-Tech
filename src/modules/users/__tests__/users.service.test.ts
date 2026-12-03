import { describe, expect, it, vi } from "vitest";
import {
  adminAssignRoleSchema,
  updateOwnProfileSchema,
} from "@/modules/users/schemas/users.schema";
import {
  adminAssignRole,
  adminUpdateUserStatus,
} from "@/modules/users/services/users.service";
import type { UsersRepository } from "@/modules/users/repositories/users.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type { UserProfileDTO } from "@/modules/users/types/users.types";

const baseTargetProfile: UserProfileDTO = {
  id: "22222222-2222-4222-8222-222222222222",
  email: "target@nexorium.in",
  fullName: "Target User",
  mobile: "+919876543210",
  accountStatus: "active",
  isActive: true,
  roles: [
    {
      id: "r1",
      userId: "22222222-2222-4222-8222-222222222222",
      role: "student",
      collegeId: null,
    },
  ],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function makeContext(role: "super_admin" | "platform_admin"): AuthenticatedContext {
  return {
    userId: "11111111-1111-4111-8111-111111111111",
    email: "admin@nexorium.in",
    profile: {
      id: "11111111-1111-4111-8111-111111111111",
      email: "admin@nexorium.in",
      fullName: "Admin User",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "ra", userId: "11111111-1111-4111-8111-111111111111", role, collegeId: null }],
    activeRoles: [role],
    partnerCollegeId: null,
  };
}

describe("users module", () => {
  it("prevents privilege escalation on updateOwnProfileSchema", () => {
    const attempt = updateOwnProfileSchema.safeParse({
      fullName: "Updated Name",
      accountStatus: "active",
      role: "super_admin",
    });
    expect(attempt.success).toBe(false);
  });

  it("blocks platform_admin from suspending a super_admin account", async () => {
    const superTarget: UserProfileDTO = {
      ...baseTargetProfile,
      roles: [{ id: "r2", userId: baseTargetProfile.id, role: "super_admin", collegeId: null }],
    };

    const repo: UsersRepository = {
      getProfileWithRoles: async () => superTarget,
      updateOwnProfileFields: async () => superTarget,
      updateUserAccountStatus: async () => superTarget,
      getCollegeById: async () => null,
      assignRole: async () => superTarget.roles[0]!,
    };

    await expect(
      adminUpdateUserStatus(
        makeContext("platform_admin"),
        superTarget.id,
        "suspended",
        "Policy violation",
        { ipAddress: "127.0.0.1", userAgent: "vitest" },
        { repo, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("rejects assigning college_admin to a non-partner college", async () => {
    const repo: UsersRepository = {
      getProfileWithRoles: async () => baseTargetProfile,
      updateOwnProfileFields: async () => baseTargetProfile,
      updateUserAccountStatus: async () => baseTargetProfile,
      getCollegeById: async () => ({
        id: "33333333-3333-4333-8333-333333333333",
        name: "Non Partner College",
        isPartner: false,
        isActive: true,
      }),
      assignRole: async () => baseTargetProfile.roles[0]!,
    };

    const parsed = adminAssignRoleSchema.parse({
      role: "college_admin",
      collegeId: "33333333-3333-4333-8333-333333333333",
    });

    await expect(
      adminAssignRole(
        makeContext("super_admin"),
        baseTargetProfile.id,
        parsed,
        { ipAddress: "127.0.0.1", userAgent: "vitest" },
        { repo, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 422, code: "UNPROCESSABLE_ENTITY" });
  });

  it("allows super_admin to assign college_admin for an active partner college and writes audit log", async () => {
    const auditMock = vi.fn();
    const repo: UsersRepository = {
      getProfileWithRoles: async () => baseTargetProfile,
      updateOwnProfileFields: async () => baseTargetProfile,
      updateUserAccountStatus: async () => baseTargetProfile,
      getCollegeById: async () => ({
        id: "33333333-3333-4333-8333-333333333333",
        name: "Partner IIT",
        isPartner: true,
        isActive: true,
      }),
      assignRole: async (userId, role, collegeId) => ({
        id: "new-role-id",
        userId,
        role,
        collegeId,
      }),
    };

    const assigned = await adminAssignRole(
      makeContext("super_admin"),
      baseTargetProfile.id,
      { role: "college_admin", collegeId: "33333333-3333-4333-8333-333333333333" },
      { ipAddress: "127.0.0.1", userAgent: "vitest" },
      { repo, audit: auditMock }
    );

    expect(assigned.role).toBe("college_admin");
    expect(assigned.collegeId).toBe("33333333-3333-4333-8333-333333333333");
    expect(auditMock).toHaveBeenCalledOnce();
  });
});
