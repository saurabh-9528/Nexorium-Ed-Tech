import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import {
  getUnreadNotificationCount,
  listMyNotifications,
} from "@/modules/notifications/services/notifications.service";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireAuth();
    const params = request.nextUrl.searchParams;
    const unreadOnly = params.get("unreadOnly") === "true";
    const includeMeta = params.get("includeMeta") === "true";
    const rawLimit = Number.parseInt(params.get("limit") ?? "50", 10);
    const rawOffset = Number.parseInt(params.get("offset") ?? "0", 10);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(rawLimit, 100))
      : 50;
    const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;

    // Fetch limit + 1 to detect whether more pages exist without an extra query.
    const [fetched, unreadCount] = await Promise.all([
      listMyNotifications(ctx.userId, unreadOnly, { limit: Math.min(limit + 1, 100), offset }),
      getUnreadNotificationCount(ctx.userId),
    ]);
    const hasMore = fetched.length > limit;
    const items = hasMore ? fetched.slice(0, limit) : fetched;

    if (includeMeta) {
      return apiSuccess({ items, unreadCount, limit, offset, hasMore });
    }

    const res = apiSuccess(items);
    res.headers.set("X-Unread-Count", String(unreadCount));
    return res;
  } catch (error) {
    return handleApiError(error);
  }
}
