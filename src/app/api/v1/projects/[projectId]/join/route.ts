import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { joinProjectTeam } from "@/modules/projects/services/projects.service";

const paramsSchema = z.object({ projectId: z.string().uuid() });

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ projectId: string }> }
) {
  try {
    const actor = await requireRole(["student"]);
    const { projectId } = paramsSchema.parse(await context.params);
    const meta = extractRequestMeta(request.headers);
    const member = await joinProjectTeam(actor, projectId, meta);
    return apiSuccess(member, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
