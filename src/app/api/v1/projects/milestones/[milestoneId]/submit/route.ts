import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { submitMilestoneSchema } from "@/modules/projects/schemas/projects.schema";
import { submitMilestoneWork } from "@/modules/projects/services/projects.service";

const paramsSchema = z.object({ milestoneId: z.string().uuid() });

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ milestoneId: string }> }
) {
  try {
    const actor = await requireRole(["student"]);
    const { milestoneId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const { submissionUrl } = submitMilestoneSchema.parse(body);
    const updated = await submitMilestoneWork(actor, milestoneId, submissionUrl);
    return apiSuccess(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
