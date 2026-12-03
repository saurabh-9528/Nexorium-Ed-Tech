import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { adminAssignRoleSchema } from "@/modules/users/schemas/users.schema";
import { adminAssignRole } from "@/modules/users/services/users.service";

const paramsSchema = z.object({
  userId: z.string().uuid(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    const actor = await requireRole(["super_admin"]);
    const { userId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = adminAssignRoleSchema.parse(body);
    const meta = extractRequestMeta(request.headers);

    const assigned = await adminAssignRole(actor, userId, input, meta);
    return apiSuccess(assigned, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
