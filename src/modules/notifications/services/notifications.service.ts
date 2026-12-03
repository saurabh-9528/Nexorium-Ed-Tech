import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { writeAuditLog } from "@/shared/lib/audit-logger";
import { getEmailProvider } from "@/shared/lib/email/resend.adapter";
import type { EmailProvider } from "@/shared/lib/email/types";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import {
  defaultNotificationsRepository,
  type NotificationsRepository,
} from "@/modules/notifications/repositories/notifications.repository";
import type { BroadcastAnnouncementInput } from "@/modules/notifications/schemas/notifications.schema";
import type { NotificationType } from "@/modules/notifications/types/notifications.types";

export interface NotificationsServiceDeps {
  repo: NotificationsRepository;
  emailProvider: EmailProvider;
  audit: typeof writeAuditLog;
}

const defaultDeps: NotificationsServiceDeps = {
  repo: defaultNotificationsRepository,
  emailProvider: getEmailProvider(),
  audit: writeAuditLog,
};

export async function sendNotification(
  input: {
    recipientId: string;
    type: NotificationType;
    title: string;
    message: string;
    actionUrl?: string | null;
    sendEmail?: boolean;
  },
  deps: NotificationsServiceDeps = defaultDeps
) {
  const created = await deps.repo.createNotifications([
    {
      recipientId: input.recipientId,
      type: input.type,
      title: input.title,
      message: input.message,
      actionUrl: input.actionUrl ?? null,
    },
  ]);

  if (input.sendEmail) {
    const email = await deps.repo.getRecipientEmail(input.recipientId);
    if (email) {
      await deps.emailProvider.sendEmail({
        to: email,
        subject: input.title,
        text: input.message,
      });
    }
  }

  return created[0] ?? null;
}

export async function listMyNotifications(
  userId: string,
  unreadOnly = false,
  deps: NotificationsServiceDeps = defaultDeps
) {
  return deps.repo.listForUser(userId, unreadOnly);
}

export async function markNotificationsRead(
  userId: string,
  notificationIds?: string[],
  all?: boolean,
  deps: NotificationsServiceDeps = defaultDeps
) {
  const updatedCount = await deps.repo.markReadForUser(
    userId,
    notificationIds,
    all
  );
  return { updatedCount };
}

export async function broadcastAnnouncement(
  actor: AuthenticatedContext,
  input: BroadcastAnnouncementInput,
  meta: RequestMeta,
  deps: NotificationsServiceDeps = defaultDeps
) {
  const isPlatformAdmin =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");
  const isCollegeAdmin =
    actor.activeRoles.includes("college_admin") && Boolean(actor.partnerCollegeId);

  if (!isPlatformAdmin && !isCollegeAdmin) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Admin or partner college admin privileges required."
    );
  }

  let scopedCollegeId: string | null = input.targetCollegeId ?? null;
  if (!isPlatformAdmin && isCollegeAdmin) {
    if (scopedCollegeId && scopedCollegeId !== actor.partnerCollegeId) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "College admins can only announce to students of their own partner college."
      );
    }
    scopedCollegeId = actor.partnerCollegeId;
  }

  const recipientIds = await deps.repo.listActiveRecipientIds(scopedCollegeId);
  await deps.repo.createNotifications(
    recipientIds.map((recipientId) => ({
      recipientId,
      type: "system" as const,
      title: input.title,
      message: input.message,
      actionUrl: input.actionUrl ?? null,
    }))
  );

  await deps.audit({
    actorId: actor.userId,
    actorRole: isPlatformAdmin ? "admin" : "college_admin",
    action: "notifications.announcement.broadcast",
    targetType: "notification",
    targetId: scopedCollegeId,
    metadata: {
      recipientCount: recipientIds.length,
      scopedCollegeId,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return { recipientCount: recipientIds.length };
}
