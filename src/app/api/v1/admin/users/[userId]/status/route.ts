import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { adminUpdateUserStatusSchema } from "@/modules/users/schemas/users.schema";
import { adminUpdateUserStatus } from "@/modules/users/services/users.service";

const paramsSchema = z.object({
  userId: z.string().uuid(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    const actor = await requireRole(["super_admin", "platform_admin"]);
    const { userId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = adminUpdateUserStatusSchema.parse(body);
    const meta = extractRequestMeta(request.headers);

    const updated = await adminUpdateUserStatus(
      actor,
      userId,
      input.status,
      input.reason,
      meta
    );
    return apiSuccess(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
