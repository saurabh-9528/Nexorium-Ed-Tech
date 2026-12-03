import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { reviewMilestoneSchema } from "@/modules/projects/schemas/projects.schema";
import { reviewMilestone } from "@/modules/projects/services/projects.service";

const paramsSchema = z.object({ milestoneId: z.string().uuid() });

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ milestoneId: string }> }
) {
  try {
    const actor = await requireRole([
      "mentor",
      "instructor",
      "platform_admin",
      "super_admin",
    ]);
    const { milestoneId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const { decision, feedback } = reviewMilestoneSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const updated = await reviewMilestone(
      actor,
      milestoneId,
      decision,
      feedback,
      meta
    );
    return apiSuccess(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
