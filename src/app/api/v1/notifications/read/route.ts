import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { markNotificationsReadSchema } from "@/modules/notifications/schemas/notifications.schema";
import { markNotificationsRead } from "@/modules/notifications/services/notifications.service";

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireAuth();
    const body = await request.json();
    const input = markNotificationsReadSchema.parse(body);
    const result = await markNotificationsRead(
      ctx.userId,
      input.notificationIds,
      input.all
    );
    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}
