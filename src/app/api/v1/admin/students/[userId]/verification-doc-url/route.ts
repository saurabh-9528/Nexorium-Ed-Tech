import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { getVerificationDocSignedUrl } from "@/modules/students/services/students.service";

const paramsSchema = z.object({
  userId: z.string().uuid(),
});

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
} as const;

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
    const response = apiSuccess(result);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  } catch (error) {
    const response = handleApiError(error);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  }
}
