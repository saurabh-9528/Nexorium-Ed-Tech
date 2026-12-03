import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { listPartnerOpportunityApplications } from "@/modules/internships/services/internships.service";

const paramsSchema = z.object({ opportunityId: z.string().uuid() });

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ opportunityId: string }> }
) {
  try {
    const actor = await requireRole(["partner", "platform_admin", "super_admin"]);
    const { opportunityId } = paramsSchema.parse(await context.params);
    const apps = await listPartnerOpportunityApplications(actor, opportunityId);
    return apiSuccess(apps);
  } catch (error) {
    return handleApiError(error);
  }
}
