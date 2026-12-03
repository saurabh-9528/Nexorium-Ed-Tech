import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { listAssignmentSubmissions } from "@/modules/assessments/services/assessments.service";

const paramsSchema = z.object({ assignmentId: z.string().uuid() });

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ assignmentId: string }> }
) {
  try {
    const actor = await requireRole([
      "instructor",
      "mentor",
      "platform_admin",
      "super_admin",
    ]);
    const { assignmentId } = paramsSchema.parse(await context.params);
    const items = await listAssignmentSubmissions(actor, assignmentId);
    return apiSuccess(items);
  } catch (error) {
    return handleApiError(error);
  }
}
