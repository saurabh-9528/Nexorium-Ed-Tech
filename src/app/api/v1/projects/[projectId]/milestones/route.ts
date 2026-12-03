import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { createMilestoneSchema } from "@/modules/projects/schemas/projects.schema";
import { createMilestone } from "@/modules/projects/services/projects.service";

const paramsSchema = z.object({ projectId: z.string().uuid() });

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  try {
    const actor = await requireAuth();
    const { projectId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = createMilestoneSchema.parse(body);
    const milestone = await createMilestone(actor, projectId, input);
    return apiSuccess(milestone, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
