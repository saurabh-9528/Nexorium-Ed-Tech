import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  NotificationDTO,
  NotificationType,
} from "@/modules/notifications/types/notifications.types";

function mapNotificationRow(row: Record<string, unknown>): NotificationDTO {
  return {
    id: row.id as string,
    recipientId: row.recipient_id as string,
    type: row.type as NotificationType,
    title: row.title as string,
    message: row.message as string,
    actionUrl: (row.action_url as string | null) ?? null,
    isRead: Boolean(row.is_read),
    readAt: (row.read_at as string | null) ?? null,
    createdAt: row.created_at as string,
  };
}

export interface NotificationsRepository {
  createNotifications(
    rows: {
      recipientId: string;
      type: NotificationType;
      title: string;
      message: string;
      actionUrl?: string | null;
    }[]
  ): Promise<NotificationDTO[]>;
  getRecipientEmail(userId: string): Promise<string | null>;
  listForUser(userId: string, unreadOnly?: boolean): Promise<NotificationDTO[]>;
  markReadForUser(
    userId: string,
    notificationIds?: string[],
    all?: boolean
  ): Promise<number>;
  listActiveRecipientIds(collegeId?: string | null): Promise<string[]>;
}

export class SupabaseNotificationsRepository implements NotificationsRepository {
  async createNotifications(
    rows: {
      recipientId: string;
      type: NotificationType;
      title: string;
      message: string;
      actionUrl?: string | null;
    }[]
  ): Promise<NotificationDTO[]> {
    if (rows.length === 0) return [];
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("notifications")
      .insert(
        rows.map((r) => ({
          recipient_id: r.recipientId,
          type: r.type,
          title: r.title,
          message: r.message,
          action_url: r.actionUrl ?? null,
        }))
      )
      .select("*");

    if (error) {
      throw new Error(`Failed to create notifications: ${error.message}`);
    }
    return (data ?? []).map((r) => mapNotificationRow(r as Record<string, unknown>));
  }

  async getRecipientEmail(userId: string): Promise<string | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("profiles")
      .select("email")
      .eq("id", userId)
      .maybeSingle();

    return (data?.email as string | undefined) ?? null;
  }

  async listForUser(
    userId: string,
    unreadOnly = false
  ): Promise<NotificationDTO[]> {
    const admin = getSupabaseAdminClient();
    let query = admin
      .from("notifications")
      .select("*")
      .eq("recipient_id", userId);

    if (unreadOnly) {
      query = query.eq("is_read", false);
    }

    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      throw new Error(`Failed to list notifications: ${error.message}`);
    }
    return (data ?? []).map((r) => mapNotificationRow(r as Record<string, unknown>));
  }

  async markReadForUser(
    userId: string,
    notificationIds?: string[],
    all?: boolean
  ): Promise<number> {
    const admin = getSupabaseAdminClient();
    let query = admin
      .from("notifications")
      .update({
        is_read: true,
        read_at: new Date().toISOString(),
      })
      .eq("recipient_id", userId)
      .eq("is_read", false);

    if (!all && notificationIds && notificationIds.length > 0) {
      query = query.in("id", notificationIds);
    }

    const { data, error } = await query.select("id");
    if (error) {
      throw new Error(`Failed to mark notifications read: ${error.message}`);
    }
    return data?.length ?? 0;
  }

  async listActiveRecipientIds(collegeId?: string | null): Promise<string[]> {
    const admin = getSupabaseAdminClient();
    if (collegeId) {
      const { data } = await admin
        .from("student_profiles")
        .select("user_id")
        .eq("college_id", collegeId);
      return (data ?? []).map((r) => r.user_id as string);
    }

    const { data } = await admin
      .from("profiles")
      .select("id")
      .eq("is_active", true)
      .limit(1000);
    return (data ?? []).map((r) => r.id as string);
  }
}

export const defaultNotificationsRepository = new SupabaseNotificationsRepository();
