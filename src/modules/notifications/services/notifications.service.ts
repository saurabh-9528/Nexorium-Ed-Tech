import "server-only";
import crypto from "node:crypto";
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
import {
  emitAnnouncementBroadcastEvent,
  emitAnnouncementTargetedEvent,
  type BusinessEventProducerDeps,
} from "@/modules/notifications/events";

export interface NotificationsServiceDeps {
  repo: NotificationsRepository;
  emailProvider: EmailProvider;
  audit: typeof writeAuditLog;
  notificationDeps?: BusinessEventProducerDeps;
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
    emailHtml?: string;
    emailText?: string;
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
        text: input.emailText ?? input.message,
        ...(input.emailHtml ? { html: input.emailHtml } : {}),
      });
    }
  }

  return created[0] ?? null;
}

/**
 * Non-blocking wrapper ensuring notification/email failures never roll back
 * or break a committed business operation.
 */
export async function sendNotificationSafely(
  input: Parameters<typeof sendNotification>[0],
  deps: NotificationsServiceDeps = defaultDeps
) {
  try {
    return await sendNotification(input, deps);
  } catch (err) {
    console.warn("[NOTIFICATION_DISPATCH_FAILED]", {
      type: input.type,
      recipientId: input.recipientId,
      error: err instanceof Error ? err.message : "unknown",
    });
    return null;
  }
}

export async function listMyNotifications(
  userId: string,
  unreadOnly = false,
  options?: { limit?: number; offset?: number },
  deps: NotificationsServiceDeps = defaultDeps
) {
  return deps.repo.listForUser(userId, unreadOnly, options);
}

export async function getUnreadNotificationCount(
  userId: string,
  deps: NotificationsServiceDeps = defaultDeps
): Promise<number> {
  if (deps.repo.countUnreadForUser) {
    return deps.repo.countUnreadForUser(userId);
  }
  const items = await deps.repo.listForUser(userId, true, { limit: 100, offset: 0 });
  return items.length;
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
  const announcementId = `ann-${crypto
    .createHash("sha256")
    .update(
      JSON.stringify([
        actor.userId,
        scopedCollegeId ?? "global",
        input.title.trim(),
        input.message.trim(),
        input.actionUrl ?? "",
      ])
    )
    .digest("hex")
    .slice(0, 24)}`;

  if (scopedCollegeId) {
    await emitAnnouncementTargetedEvent(
      {
        announcementId,
        collegeId: scopedCollegeId,
        recipientIds,
        title: input.title,
        message: input.message,
        actionUrl: input.actionUrl ?? "/dashboard/notifications",
      },
      deps.notificationDeps
    );
  } else {
    await emitAnnouncementBroadcastEvent(
      {
        announcementId,
        recipientIds,
        title: input.title,
        message: input.message,
        actionUrl: input.actionUrl ?? "/dashboard/notifications",
      },
      deps.notificationDeps
    );
  }

  await deps.audit({
    actorId: actor.userId,
    actorRole: isPlatformAdmin ? "admin" : "college_admin",
    action: scopedCollegeId
      ? "notifications.announcement.targeted"
      : "notifications.announcement.broadcast",
    targetType: "notification",
    targetId: scopedCollegeId,
    metadata: {
      announcementId,
      recipientCount: recipientIds.length,
      scopedCollegeId,
    },
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent,
  });

  return { recipientCount: recipientIds.length, announcementId };
}
