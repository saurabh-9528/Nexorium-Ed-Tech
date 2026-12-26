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
  listForUser(
    userId: string,
    unreadOnly?: boolean,
    options?: { limit?: number; offset?: number }
  ): Promise<NotificationDTO[]>;
  countUnreadForUser?(userId: string): Promise<number>;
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
    unreadOnly = false,
    options?: { limit?: number; offset?: number }
  ): Promise<NotificationDTO[]> {
    const admin = getSupabaseAdminClient();
    const limit = Math.max(1, Math.min(options?.limit ?? 50, 100));
    const offset = Math.max(0, options?.offset ?? 0);
    let query = admin
      .from("notifications")
      .select("*")
      .eq("recipient_id", userId);

    if (unreadOnly) {
      query = query.eq("is_read", false);
    }

    const { data, error } = await query
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      throw new Error(`Failed to list notifications: ${error.message}`);
    }
    return (data ?? []).map((r) => mapNotificationRow(r as Record<string, unknown>));
  }

  async countUnreadForUser(userId: string): Promise<number> {
    const admin = getSupabaseAdminClient();
    const { count, error } = await admin
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", userId)
      .eq("is_read", false);

    if (error) {
      throw new Error(`Failed to count unread notifications: ${error.message}`);
    }
    return count ?? 0;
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
    const PAGE_SIZE = 1000;
    const MAX_PAGES = 10;

    if (collegeId) {
      const { data: studentRows, error: studentError } = await admin
        .from("student_profiles")
        .select("user_id")
        .eq("college_id", collegeId);

      if (studentError) {
        throw new Error(`Failed to resolve college recipients: ${studentError.message}`);
      }

      const studentIds = (studentRows ?? [])
        .map((r) => r.user_id as string)
        .filter((id): id is string => typeof id === "string" && id.length > 0);
      if (studentIds.length === 0) return [];

      const activeIds: string[] = [];
      for (let i = 0; i < studentIds.length; i += 200) {
        const chunk = studentIds.slice(i, i + 200);
        const { data: profiles, error: profileError } = await admin
          .from("profiles")
          .select("id")
          .in("id", chunk)
          .eq("is_active", true)
          .eq("account_status", "active");
        if (profileError) {
          throw new Error(`Failed to filter active college recipients: ${profileError.message}`);
        }
        for (const p of profiles ?? []) {
          activeIds.push(p.id as string);
        }
      }
      return Array.from(new Set(activeIds));
    }

    const recipients: string[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data, error } = await admin
        .from("profiles")
        .select("id")
        .eq("is_active", true)
        .eq("account_status", "active")
        .order("id", { ascending: true })
        .range(from, to);

      if (error) {
        throw new Error(`Failed to resolve active platform recipients: ${error.message}`);
      }
      const rows = data ?? [];
      for (const r of rows) {
        recipients.push(r.id as string);
      }
      if (rows.length < PAGE_SIZE) break;
    }
    return Array.from(new Set(recipients));
  }
}

export const defaultNotificationsRepository = new SupabaseNotificationsRepository();
