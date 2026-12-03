import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { reviewCollegeAdditionRequestSchema } from "@/modules/colleges/schemas/colleges.schema";
import { reviewCollegeAdditionRequest } from "@/modules/colleges/services/colleges.service";

const paramsSchema = z.object({
  requestId: z.string().uuid(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ requestId: string }> }
) {
  try {
    const actor = await requireRole(["platform_admin", "super_admin"]);
    const { requestId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = reviewCollegeAdditionRequestSchema.parse(body);
    const meta = extractRequestMeta(request.headers);

    const updated = await reviewCollegeAdditionRequest(
      actor,
      requestId,
      input,
      meta
    );
    return apiSuccess(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
