import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { listMyNotifications } from "@/modules/notifications/services/notifications.service";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireAuth();
    const unreadOnly = request.nextUrl.searchParams.get("unreadOnly") === "true";
    const items = await listMyNotifications(ctx.userId, unreadOnly);
    return apiSuccess(items);
  } catch (error) {
    return handleApiError(error);
  }
}
