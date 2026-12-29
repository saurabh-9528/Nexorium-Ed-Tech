import { describe, expect, it, vi } from "vitest";
import { adminUpdateUserStatus } from "@/modules/users/services/users.service";
import type { UsersRepository } from "@/modules/users/repositories/users.repository";
import type { UserProfileDTO } from "@/modules/users/types/users.types";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";

function makeProfile(overrides: Partial<UserProfileDTO> = {}): UserProfileDTO {
  return {
    id: "user-1",
    email: "student@example.test",
    fullName: "Synthetic Student",
    mobile: "+919876543210",
    accountStatus: "active",
    isActive: true,
    sessionRevokedAt: null,
    roles: [{ id: "r1", userId: "user-1", role: "student", collegeId: null }],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeAdminActor(role: "platform_admin" | "super_admin" = "platform_admin"): AuthenticatedContext {
  return {
    userId: "admin-1",
    email: "admin@example.test",
    profile: {
      id: "admin-1",
      email: "admin@example.test",
      fullName: "Synthetic Admin",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "ra", userId: "admin-1", role, collegeId: null }],
    activeRoles: [role],
    partnerCollegeId: null,
  };
}

function makeRepo(initial: UserProfileDTO): UsersRepository {
  let state = { ...initial };
  return {
    getProfileWithRoles: async () => state,
    updateOwnProfileFields: async () => state,
    updateUserAccountStatus: async (_id, status, options) => {
      state = {
        ...state,
        accountStatus: status,
        isActive: status !== "suspended",
        ...(options?.sessionRevokedAt !== undefined
          ? { sessionRevokedAt: options.sessionRevokedAt }
          : {}),
      };
      return state;
    },
    countActiveSuperAdmins: async () => 1,
    setAuthBan: async () => {},
    getCollegeById: async () => null,
    assignRole: async () => {
      throw new Error("unused");
    },
  };
}

const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

describe("P05C-04C adminUpdateUserStatus session revocation", () => {
  it("suspends account fail-closed, sets sessionRevokedAt, applies Auth ban, and logs audit", async () => {
    const repo = makeRepo(makeProfile());
    const updateSpy = vi.spyOn(repo, "updateUserAccountStatus");
    const banSpy = vi.spyOn(repo, "setAuthBan");
    const auditSpy = vi.fn();

    const updated = await adminUpdateUserStatus(
      makeAdminActor(),
      "user-1",
      "suspended",
      "Policy violation test",
      meta,
      { repo, audit: auditSpy }
    );

    expect(updated?.accountStatus).toBe("suspended");
    expect(updated?.isActive).toBe(false);
    expect(updated?.sessionRevokedAt).toBeTruthy();
    expect(updateSpy).toHaveBeenCalledWith("user-1", "suspended", {
      sessionRevokedAt: expect.any(String),
    });
    expect(banSpy).toHaveBeenCalledWith("user-1", true);
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "admin.user.status_updated",
        metadata: expect.objectContaining({
          fromStatus: "active",
          toStatus: "suspended",
          authBanApplied: true,
          revocationStatus: "succeeded",
        }),
      })
    );
  });

  it("keeps account suspended and throws 502 with failed audit when Auth ban fails", async () => {
    const repo = makeRepo(makeProfile());
    vi.spyOn(repo, "setAuthBan").mockRejectedValue(new Error("GoTrue unavailable"));
    const auditSpy = vi.fn();

    await expect(
      adminUpdateUserStatus(
        makeAdminActor(),
        "user-1",
        "suspended",
        "Security lock",
        meta,
        { repo, audit: auditSpy }
      )
    ).rejects.toMatchObject({ statusCode: 502 });

    const persisted = await repo.getProfileWithRoles("user-1");
    expect(persisted?.accountStatus).toBe("suspended");
    expect(persisted?.sessionRevokedAt).toBeTruthy();
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          authBanApplied: false,
          revocationStatus: "failed",
        }),
      })
    );
  });

  it("handles duplicate suspension idempotently without bumping sessionRevokedAt", async () => {
    const existingRevokedAt = "2026-12-28T10:00:00.000Z";
    const repo = makeRepo(
      makeProfile({
        accountStatus: "suspended",
        isActive: false,
        sessionRevokedAt: existingRevokedAt,
      })
    );
    const updateSpy = vi.spyOn(repo, "updateUserAccountStatus");
    const banSpy = vi.spyOn(repo, "setAuthBan");

    const result = await adminUpdateUserStatus(
      makeAdminActor(),
      "user-1",
      "suspended",
      "Duplicate request",
      meta,
      { repo, audit: vi.fn() }
    );

    expect(result?.sessionRevokedAt).toBe(existingRevokedAt);
    expect(updateSpy).not.toHaveBeenCalled();
    expect(banSpy).toHaveBeenCalledWith("user-1", true);
  });

  it("prevents suspending the last active super_admin", async () => {
    const repo = makeRepo(
      makeProfile({
        id: "super-1",
        roles: [{ id: "rs", userId: "super-1", role: "super_admin", collegeId: null }],
      })
    );
    vi.spyOn(repo, "countActiveSuperAdmins").mockResolvedValue(1);

    await expect(
      adminUpdateUserStatus(
        makeAdminActor("super_admin"),
        "super-1",
        "suspended",
        "Attempt lockout",
        meta,
        { repo, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it("clears Auth ban before reactivating and preserves sessionRevokedAt", async () => {
    const existingRevokedAt = "2026-12-28T10:00:00.000Z";
    const repo = makeRepo(
      makeProfile({
        accountStatus: "suspended",
        isActive: false,
        sessionRevokedAt: existingRevokedAt,
      })
    );
    const callOrder: string[] = [];
    vi.spyOn(repo, "setAuthBan").mockImplementation(async () => {
      callOrder.push("unban");
    });
    const origUpdate = repo.updateUserAccountStatus.bind(repo);
    vi.spyOn(repo, "updateUserAccountStatus").mockImplementation(async (...args) => {
      callOrder.push("updateProfile");
      return origUpdate(...args);
    });

    const reactivated = await adminUpdateUserStatus(
      makeAdminActor(),
      "user-1",
      "active",
      "Appeal approved",
      meta,
      { repo, audit: vi.fn() }
    );

    expect(callOrder).toEqual(["unban", "updateProfile"]);
    expect(reactivated?.accountStatus).toBe("active");
    expect(reactivated?.sessionRevokedAt).toBe(existingRevokedAt);
  });

  it("leaves account suspended when Auth unban fails during reactivation", async () => {
    const repo = makeRepo(
      makeProfile({
        accountStatus: "suspended",
        isActive: false,
        sessionRevokedAt: "2026-12-28T10:00:00.000Z",
      })
    );
    vi.spyOn(repo, "setAuthBan").mockRejectedValue(new Error("GoTrue down"));
    const updateSpy = vi.spyOn(repo, "updateUserAccountStatus");

    await expect(
      adminUpdateUserStatus(
        makeAdminActor(),
        "user-1",
        "active",
        "Try reactivate",
        meta,
        { repo, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 502 });

    expect(updateSpy).not.toHaveBeenCalled();
  });
});
