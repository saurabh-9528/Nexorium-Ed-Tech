import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { getVerificationDocSignedUrl } from "@/modules/students/services/students.service";

const paramsSchema = z.object({
  userId: z.string().uuid(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    const actor = await requireRole([
      "college_admin",
      "platform_admin",
      "super_admin",
      "student",
    ]);
    const { userId } = paramsSchema.parse(await context.params);
    const result = await getVerificationDocSignedUrl(actor, userId);
    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}
