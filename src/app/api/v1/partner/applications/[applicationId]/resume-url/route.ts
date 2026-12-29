import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { getPartnerApplicationResumeUrl } from "@/modules/placements/services/placements.service";

const paramsSchema = z.object({ applicationId: z.string().uuid() });

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
} as const;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ applicationId: string }> }
) {
  try {
    const actor = await requireRole(["partner", "platform_admin", "super_admin"]);
    const { applicationId } = paramsSchema.parse(await context.params);
    const meta = extractRequestMeta(request.headers);
    const result = await getPartnerApplicationResumeUrl(actor, applicationId, meta);
    const response = apiSuccess(result);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  } catch (error) {
    const response = handleApiError(error);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  }
}
