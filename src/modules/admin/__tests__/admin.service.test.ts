import { describe, expect, it } from "vitest";
import { listAuditLogs } from "@/modules/admin/services/admin.service";
import type { AdminRepository } from "@/modules/admin/repositories/admin.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";

function makeContext(role: "student" | "platform_admin" | "super_admin"): AuthenticatedContext {
  return {
    userId: "u-1",
    email: "u@nexorium.in",
    profile: {
      id: "u-1",
      email: "u@nexorium.in",
      fullName: "User",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: "u-1", role, collegeId: null }],
    activeRoles: [role],
    partnerCollegeId: null,
  };
}

describe("admin.service", () => {
  it("blocks non-admin from viewing audit logs and excludes super_admin logs for platform_admin", async () => {
    const capturedFlags: boolean[] = [];
    const repo: AdminRepository = {
      listAuditLogs: async (_filters, excludeSuper) => {
        capturedFlags.push(excludeSuper);
        return { items: [], total: 0 };
      },
      getPlatformHealthCounts: async () => ({
        pendingCollegeRequests: 0,
        pendingStudentVerifications: 0,
        openOpportunities: 0,
        recentAuditCount: 0,
      }),
    };

    await expect(
      listAuditLogs(makeContext("student"), { page: 1, limit: 20 }, { repo })
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await listAuditLogs(makeContext("platform_admin"), { page: 1, limit: 20 }, { repo });
    await listAuditLogs(makeContext("super_admin"), { page: 1, limit: 20 }, { repo });

    expect(capturedFlags).toEqual([true, false]);
  });
});
