import "server-only";
import { z } from "zod";
import { SupabaseNotificationOutboxRepository } from "../repositories/notification-outbox.repository";
import { buildOutboxIdempotencyKey, type NotificationOutboxRepository } from "./notification-outbox.service";
import { describeEvent, eventSchema, renderEmail, type NotificationEvent } from "./notification-content";

export function enqueueNotificationEvent(event: NotificationEvent, repo?: NotificationOutboxRepository) {
  return enqueueNotificationDeliveries([event], repo);
}

// Server services must resolve and authorize recipients before calling this interface.
export async function enqueueNotificationDeliveries(events: NotificationEvent[],
  repo: NotificationOutboxRepository = new SupabaseNotificationOutboxRepository()) {
  const entries: Parameters<NotificationOutboxRepository["enqueue"]>[0] = [];
  try {
    for (const e of z.array(eventSchema).min(1).max(100).parse(events)) {
      const { notificationType, template } = describeEvent(e.eventType);
      const base = { occurrenceId: e.occurrenceId, sourceId: e.sourceId, actionUrl: e.actionUrl };
      for (const deliveryChannel of new Set(e.channels)) {
        const mail = deliveryChannel === "email";
        const templateKey = mail ? template : "in_app";
        if (!templateKey) throw new Error();
        const payload = mail ? { ...base, variables: e.variables }
          : { ...base, notificationType, title: e.title, message: e.message };
        if (mail) renderEmail(e.eventType, templateKey, payload);
        for (const recipientUserId of new Set(e.recipientIds)) {
          if (entries.length >= 100) throw new Error();
          entries.push({ eventType: e.eventType, recipientUserId, deliveryChannel, templateKey, payload,
            nextAttemptAt: e.scheduledAt,
            idempotencyKey: buildOutboxIdempotencyKey(e.eventType, e.occurrenceId, recipientUserId, deliveryChannel) });
        }
      }
    }
  } catch {
    throw new Error("INVALID_NOTIFICATION_EVENT");
  }
  return repo.enqueue(entries);
}
