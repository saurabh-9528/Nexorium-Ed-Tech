import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { getDeletionRequestDetail } from "@/modules/account-lifecycle/services/account-anonymization.service";

const paramsSchema = z.object({ requestId: z.string().uuid() });

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ requestId: string }> }
) {
  try {
    const actor = await requireRole(["super_admin", "platform_admin"]);
    const { requestId } = paramsSchema.parse(await context.params);
    const result = await getDeletionRequestDetail(actor, requestId);
    return apiSuccess(result, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
