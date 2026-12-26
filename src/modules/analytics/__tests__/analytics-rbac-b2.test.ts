import { describe, expect, it, vi } from "vitest";
import { getAnalyticsForActor } from "@/modules/analytics/services/analytics.service";
import type { AnalyticsRepository } from "@/modules/analytics/repositories/analytics.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";

function makeActor(role: AuthenticatedContext["activeRoles"][number]): AuthenticatedContext {
  return {
    userId: `user-${role}`,
    email: `${role}@nexorium.in`,
    profile: {
      id: `user-${role}`,
      email: `${role}@nexorium.in`,
      fullName: role,
      mobile: null,
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: `user-${role}`, role, collegeId: null }],
    activeRoles: [role],
    partnerCollegeId: null,
  };
}

const repo: AnalyticsRepository = {
  getStudentAnalytics: vi.fn().mockResolvedValue({
    scope: "student",
    enrolledCoursesCount: 2,
    averageProgressPercent: 50,
    gradedAssignmentsAverageScore: 80,
    earnedCertificatesCount: 1,
    applicationsByStatus: {},
  }),
  getCollegeAdminAnalytics: vi.fn(),
  getPlatformAnalytics: vi.fn().mockResolvedValue({
    scope: "platform_admin",
    totalUsersCount: 100,
    totalStudentsCount: 80,
    verifiedStudentsCount: 50,
    totalCoursesCount: 10,
    totalEnrollmentsCount: 120,
    totalPaymentsPaise: 500000,
    totalCertificatesCount: 20,
    totalOpportunitiesCount: 15,
  }),
};

describe("BUG-036 analytics role-scoping policy", () => {
  it("rejects instructor, mentor, and partner roles instead of returning student analytics", async () => {
    for (const role of ["instructor", "mentor", "partner"] as const) {
      await expect(getAnalyticsForActor(makeActor(role), null, { repo })).rejects.toMatchObject({
        statusCode: 403,
        code: "FORBIDDEN",
      });
    }
  });

  it("still returns student analytics for students and platform analytics for admins", async () => {
    const stu = await getAnalyticsForActor(makeActor("student"), null, { repo });
    expect(stu.scope).toBe("student");

    const adm = await getAnalyticsForActor(makeActor("platform_admin"), null, { repo });
    expect(adm.scope).toBe("platform_admin");
  });
});
