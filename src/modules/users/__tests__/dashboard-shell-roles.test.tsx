import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DashboardShell } from "@/modules/users/components/DashboardShell";
import { DashboardMobileNav } from "@/shared/components/DashboardMobileNav";
import type { AppRole, AuthenticatedContext } from "@/modules/auth/types/auth.types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

function makeContext(
  role: AppRole,
  partnerCollegeId: string | null = null
): AuthenticatedContext {
  const userId = `00000000-0000-0000-0000-${role.length.toString().padStart(12, "0")}`;
  return {
    userId,
    email: `${role}@test.nexorium.in`,
    profile: {
      id: userId,
      email: `${role}@test.nexorium.in`,
      fullName: `Synthetic ${role}`,
      mobile: null,
      accountStatus: "active",
      isActive: true,
    },
    roles: [
      {
        id: `role-${role}`,
        userId,
        role,
        collegeId: partnerCollegeId,
      },
    ],
    activeRoles: [role],
    partnerCollegeId,
  };
}

describe("DashboardShell role-based navigation & DashboardMobileNav (QA-FIX-02)", () => {
  it("shows verification warning and student tiles for unverified student; hides admin/partner/instructor tiles", () => {
    const html = renderToStaticMarkup(
      <DashboardShell context={makeContext("student")} hasVerifiedStudentProfile={false} />
    );
    expect(html).toContain("College verification pending");
    expect(html).toContain("/dashboard/onboarding");
    expect(html).toContain("My Learning");
    expect(html).toContain("My Certificates");
    expect(html).not.toContain("Instructor Studio");
    expect(html).not.toContain("Partner Portal");
    expect(html).not.toContain("User Administration");
    expect(html).not.toContain("Audit Logs");
  });

  it("hides verification warning for verified student", () => {
    const html = renderToStaticMarkup(
      <DashboardShell context={makeContext("student")} hasVerifiedStudentProfile={true} />
    );
    expect(html).not.toContain("College verification pending");
    expect(html).toContain("My Learning");
  });

  it("shows Instructor Studio only to instructor/admin roles", () => {
    const html = renderToStaticMarkup(
      <DashboardShell context={makeContext("instructor")} hasVerifiedStudentProfile={false} />
    );
    expect(html).toContain("Instructor Studio");
    expect(html).not.toContain("Partner Portal");
    expect(html).not.toContain("User Administration");
    expect(html).not.toContain("Audit Logs");
  });

  it("shows mentor baseline modules without privileged admin tiles", () => {
    const html = renderToStaticMarkup(
      <DashboardShell context={makeContext("mentor")} hasVerifiedStudentProfile={false} />
    );
    expect(html).toContain("Projects");
    expect(html).not.toContain("Instructor Studio");
    expect(html).not.toContain("Partner Portal");
    expect(html).not.toContain("User Administration");
  });

  it("shows Partner Portal to partner without admin links", () => {
    const html = renderToStaticMarkup(
      <DashboardShell context={makeContext("partner")} hasVerifiedStudentProfile={false} />
    );
    expect(html).toContain("Partner Portal");
    expect(html).not.toContain("Verification Reviews");
    expect(html).not.toContain("User Administration");
  });

  it("shows tenant-scoped Verification Reviews to college_admin with partnerCollegeId", () => {
    const tenantId = "11111111-1111-1111-1111-111111111111";
    const html = renderToStaticMarkup(
      <DashboardShell
        context={makeContext("college_admin", tenantId)}
        hasVerifiedStudentProfile={false}
      />
    );
    expect(html).toContain("Verification Reviews");
    expect(html).toContain(tenantId);
    expect(html).not.toContain("User Administration");
    expect(html).not.toContain("Audit Logs");
  });

  it("shows all governance tiles to platform_admin and super_admin", () => {
    for (const role of ["platform_admin", "super_admin"] as const) {
      const html = renderToStaticMarkup(
        <DashboardShell context={makeContext(role)} hasVerifiedStudentProfile={false} />
      );
      expect(html).toContain("Instructor Studio");
      expect(html).toContain("Partner Portal");
      expect(html).toContain("Verification Reviews");
      expect(html).toContain("User Administration");
      expect(html).toContain("Audit Logs");
    }
  });

  it("renders accessible mobile workspace toggle (QA-BUG-014)", () => {
    const html = renderToStaticMarkup(<DashboardMobileNav />);
    expect(html).toContain('aria-label="Open workspace menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="dashboard-mobile-nav-panel"');
  });

  it("shows Analytics tile only for roles authorized by getAnalyticsForActor (DEF-003)", () => {
    const tenantId = "11111111-1111-1111-1111-111111111111";

    for (const role of ["student", "platform_admin", "super_admin"] as const) {
      const html = renderToStaticMarkup(
        <DashboardShell context={makeContext(role)} hasVerifiedStudentProfile={false} />
      );
      expect(html).toContain("/dashboard/analytics");
    }

    const collegeAdminWithTenant = renderToStaticMarkup(
      <DashboardShell
        context={makeContext("college_admin", tenantId)}
        hasVerifiedStudentProfile={false}
      />
    );
    expect(collegeAdminWithTenant).toContain("/dashboard/analytics");

    for (const role of ["instructor", "mentor", "partner", "college_admin"] as const) {
      const html = renderToStaticMarkup(
        <DashboardShell context={makeContext(role, null)} hasVerifiedStudentProfile={false} />
      );
      expect(html).not.toContain("/dashboard/analytics");
    }
  });

  it("preserves Analytics tile for multi-role accounts that include an authorized role (DEF-003)", () => {
    const base = makeContext("instructor");
    const multiRole: AuthenticatedContext = {
      ...base,
      activeRoles: ["instructor", "student"],
      roles: [
        ...base.roles,
        { id: "role-student", userId: base.userId, role: "student", collegeId: null },
      ],
    };
    const html = renderToStaticMarkup(
      <DashboardShell context={multiRole} hasVerifiedStudentProfile={true} />
    );
    expect(html).toContain("Instructor Studio");
    expect(html).toContain("My Learning");
    expect(html).toContain("/dashboard/analytics");
  });
});
