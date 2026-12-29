import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  AdminUsersWorkspace,
  type AdminUserSummary,
} from "@/modules/admin/components/AdminUsersWorkspace";

const SAMPLE_USERS: AdminUserSummary[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    fullName: "Protected Super Admin",
    email: "super@synthetic.nexorium.test",
    accountStatus: "active",
    isActive: true,
    roles: ["super_admin"],
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    fullName: "Active Student",
    email: "student@synthetic.nexorium.test",
    accountStatus: "active",
    isActive: true,
    roles: ["student"],
  },
  {
    id: "33333333-3333-4333-8333-333333333333",
    fullName: "Suspended Learner",
    email: "suspended@synthetic.nexorium.test",
    accountStatus: "suspended",
    isActive: false,
    roles: ["student"],
  },
];

describe("AdminUsersWorkspace role-assignment permissions (DEF-002)", () => {
  it("shows Assign Role controls and Suspend/Reactivate for super_admin", () => {
    const html = renderToStaticMarkup(
      <AdminUsersWorkspace
        initialUsers={SAMPLE_USERS}
        canAssignPlatformAdmin={true}
        canAssignRoles={true}
      />
    );
    expect(html).toContain("Assign Role");
    expect(html).toContain('id="role-22222222-2222-4222-8222-222222222222"');
    expect(html).toContain("platform_admin");
    expect(html).toContain("Suspend");
    expect(html).toContain("Reactivate");
    // Protected super_admin card never shows role/suspend controls
    expect(html).not.toContain('id="role-11111111-1111-4111-8111-111111111111"');
  });

  it("hides Assign Role controls for platform_admin while preserving Suspend/Reactivate", () => {
    const html = renderToStaticMarkup(
      <AdminUsersWorkspace
        initialUsers={SAMPLE_USERS}
        canAssignPlatformAdmin={false}
        canAssignRoles={false}
      />
    );
    expect(html).not.toContain("Assign Role");
    expect(html).not.toContain('id="role-22222222-2222-4222-8222-222222222222"');
    expect(html).toContain("Suspend");
    expect(html).toContain("Reactivate");
    expect(html).toContain("Deletion requests");
  });

  it("defaults canAssignRoles to canAssignPlatformAdmin when omitted", () => {
    const html = renderToStaticMarkup(
      <AdminUsersWorkspace
        initialUsers={SAMPLE_USERS}
        canAssignPlatformAdmin={false}
      />
    );
    expect(html).not.toContain("Assign Role");
    expect(html).toContain("Suspend");
    expect(html).toContain("Reactivate");
  });
});
