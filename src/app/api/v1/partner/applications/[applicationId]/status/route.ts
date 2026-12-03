import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { updateApplicationStatusSchema } from "@/modules/internships/schemas/internships.schema";
import { updateApplicationStatus } from "@/modules/internships/services/internships.service";

const paramsSchema = z.object({ applicationId: z.string().uuid() });

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ applicationId: string }> }
) {
  try {
    const actor = await requireRole(["partner", "platform_admin", "super_admin"]);
    const { applicationId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = updateApplicationStatusSchema.parse(body);
    const meta = extractRequestMeta(request.headers);

    const updated = await updateApplicationStatus(
      actor,
      applicationId,
      input.status,
      input.partnerNotes ?? null,
      meta
    );
    return apiSuccess(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
