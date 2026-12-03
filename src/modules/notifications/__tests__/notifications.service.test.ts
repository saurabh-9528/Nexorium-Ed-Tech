import { describe, expect, it, vi } from "vitest";
import {
  broadcastAnnouncement,
  markNotificationsRead,
} from "@/modules/notifications/services/notifications.service";
import type { NotificationsRepository } from "@/modules/notifications/repositories/notifications.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import { ResendEmailProvider } from "@/shared/lib/email/resend.adapter";

function makeCollegeAdmin(collegeId: string): AuthenticatedContext {
  return {
    userId: "cadmin-1",
    email: "cadmin@college.ac.in",
    profile: {
      id: "cadmin-1",
      email: "cadmin@college.ac.in",
      fullName: "College Admin",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: "cadmin-1", role: "college_admin", collegeId }],
    activeRoles: ["college_admin"],
    partnerCollegeId: collegeId,
  };
}

describe("notifications.service", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

  it("scopes markNotificationsRead strictly to caller userId", async () => {
    const markSpy = vi.fn().mockResolvedValue(2);
    const repo: NotificationsRepository = {
      createNotifications: async () => [],
      getRecipientEmail: async () => null,
      listForUser: async () => [],
      markReadForUser: markSpy,
      listActiveRecipientIds: async () => [],
    };

    const res = await markNotificationsRead("user-123", undefined, true, {
      repo,
      emailProvider: new ResendEmailProvider(),
      audit: vi.fn(),
    });

    expect(res.updatedCount).toBe(2);
    expect(markSpy).toHaveBeenCalledWith("user-123", undefined, true);
  });

  it("blocks college_admin from announcing to another college", async () => {
    const repo: NotificationsRepository = {
      createNotifications: async () => [],
      getRecipientEmail: async () => null,
      listForUser: async () => [],
      markReadForUser: async () => 0,
      listActiveRecipientIds: async () => ["stu-1"],
    };

    await expect(
      broadcastAnnouncement(
        makeCollegeAdmin("col-a"),
        { title: "Drive Notice", message: "Campus drive tomorrow", targetCollegeId: "col-b" },
        meta,
        {
          repo,
          emailProvider: new ResendEmailProvider(),
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });
});
