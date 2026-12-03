import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { getPartnerApplicationResumeUrl } from "@/modules/placements/services/placements.service";

const paramsSchema = z.object({ applicationId: z.string().uuid() });

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ applicationId: string }> }
) {
  try {
    const actor = await requireRole(["partner", "platform_admin", "super_admin"]);
    const { applicationId } = paramsSchema.parse(await context.params);
    const meta = extractRequestMeta(request.headers);
    const result = await getPartnerApplicationResumeUrl(actor, applicationId, meta);
    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}
