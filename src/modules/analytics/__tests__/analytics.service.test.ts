import { describe, expect, it } from "vitest";
import {
  getAnalyticsForActor,
  getCollegeAdminAnalytics,
} from "@/modules/analytics/services/analytics.service";
import type { AnalyticsRepository } from "@/modules/analytics/repositories/analytics.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";

function makeContext(
  role: "student" | "college_admin" | "platform_admin",
  collegeId: string | null = null
): AuthenticatedContext {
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
    roles: [{ id: "r1", userId: "u-1", role, collegeId }],
    activeRoles: [role],
    partnerCollegeId: role === "college_admin" ? collegeId : null,
  };
}

const repo: AnalyticsRepository = {
  getStudentAnalytics: async () => ({
    scope: "student",
    enrolledCoursesCount: 3,
    averageProgressPercent: 67,
    gradedAssignmentsAverageScore: 88,
    earnedCertificatesCount: 1,
    applicationsByStatus: { applied: 2 },
  }),
  getCollegeAdminAnalytics: async (collegeId) => ({
    scope: "college_admin",
    collegeId,
    verifiedStudentsCount: 120,
    pendingStudentsCount: 5,
    completedEnrollmentsCount: 80,
    totalApplicationsCount: 40,
    offeredCount: 12,
  }),
  getPlatformAnalytics: async () => ({
    scope: "platform",
    totalUsersCount: 5000,
    verifiedStudentsCount: 3200,
    partnerCollegesCount: 45,
    nonPartnerCollegesCount: 310,
    activeEnrollmentsCount: 1800,
    grossCapturedRevenuePaise: 4500000,
    issuedCertificatesCount: 600,
    placementOffersCount: 95,
  }),
};

describe("analytics.service", () => {
  it("blocks college_admin from querying another college's analytics", async () => {
    await expect(
      getCollegeAdminAnalytics(makeContext("college_admin", "col-a"), "col-b", {
        repo,
      })
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("dispatches role-scoped analytics strictly by server-verified role", async () => {
    const stu = await getAnalyticsForActor(makeContext("student"), null, { repo });
    expect(stu.scope).toBe("student");

    const cadmin = await getAnalyticsForActor(
      makeContext("college_admin", "col-a"),
      null,
      { repo }
    );
    expect(cadmin.scope).toBe("college_admin");

    const padmin = await getAnalyticsForActor(
      makeContext("platform_admin"),
      null,
      { repo }
    );
    expect(padmin.scope).toBe("platform");
  });
});
