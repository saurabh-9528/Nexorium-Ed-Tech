import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { broadcastAnnouncementSchema } from "@/modules/notifications/schemas/notifications.schema";
import { broadcastAnnouncement } from "@/modules/notifications/services/notifications.service";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole([
      "college_admin",
      "platform_admin",
      "super_admin",
    ]);
    const body = await request.json();
    const input = broadcastAnnouncementSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const result = await broadcastAnnouncement(actor, input, meta);
    return apiSuccess(result, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
