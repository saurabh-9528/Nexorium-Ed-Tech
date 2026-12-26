import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { getInstructorSubmissionFileUrl } from "@/modules/assessments/services/assessments.service";

const paramsSchema = z.object({ submissionId: z.string().uuid() });

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
} as const;

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ submissionId: string }> }
) {
  try {
    const actor = await requireRole([
      "instructor",
      "mentor",
      "platform_admin",
      "super_admin",
    ]);
    const { submissionId } = paramsSchema.parse(await context.params);
    const result = await getInstructorSubmissionFileUrl(actor, submissionId);
    const response = apiSuccess(result, 200);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  } catch (error) {
    const response = handleApiError(error);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  }
}
