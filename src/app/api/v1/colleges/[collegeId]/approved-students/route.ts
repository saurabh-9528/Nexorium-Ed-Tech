import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { uploadApprovedRosterSchema } from "@/modules/colleges/schemas/colleges.schema";
import { uploadApprovedStudentRoster } from "@/modules/colleges/services/colleges.service";

const paramsSchema = z.object({
  collegeId: z.string().uuid(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ collegeId: string }> }
) {
  try {
    const actor = await requireRole([
      "college_admin",
      "platform_admin",
      "super_admin",
    ]);
    const { collegeId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = uploadApprovedRosterSchema.parse(body);
    const meta = extractRequestMeta(request.headers);

    const result = await uploadApprovedStudentRoster(
      actor,
      collegeId,
      input.entries,
      meta
    );
    return apiSuccess(result, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
