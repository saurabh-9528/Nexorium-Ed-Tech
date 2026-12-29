import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { rejectDeletionSchema } from "@/modules/account-lifecycle/schemas/account-lifecycle.schema";
import { rejectDeletionRequest } from "@/modules/account-lifecycle/services/account-anonymization.service";

const paramsSchema = z.object({ requestId: z.string().uuid() });

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ requestId: string }> }
) {
  try {
    const actor = await requireRole(["super_admin", "platform_admin"]);
    const { requestId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = rejectDeletionSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const result = await rejectDeletionRequest(actor, requestId, input, meta);
    return apiSuccess(result, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
