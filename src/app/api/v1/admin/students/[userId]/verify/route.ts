import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { reviewStudentVerificationSchema } from "@/modules/students/schemas/students.schema";
import { reviewStudentVerification } from "@/modules/students/services/students.service";

const paramsSchema = z.object({
  userId: z.string().uuid(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ userId: string }> }
) {
  try {
    const actor = await requireRole([
      "college_admin",
      "platform_admin",
      "super_admin",
    ]);
    const { userId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = reviewStudentVerificationSchema.parse(body);
    const meta = extractRequestMeta(request.headers);

    const updated = await reviewStudentVerification(actor, userId, input, meta);
    return apiSuccess(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
