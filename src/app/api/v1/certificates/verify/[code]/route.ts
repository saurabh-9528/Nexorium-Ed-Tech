import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { extractRequestMeta } from "@/modules/auth/services/auth-guard.service";
import { verifyCertificateByCode } from "@/modules/certificates/services/certificates.service";

const paramsSchema = z.object({
  code: z.string().trim().min(8).max(128),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ code: string }> }
) {
  try {
    const { code } = paramsSchema.parse(await context.params);
    const meta = extractRequestMeta(request.headers);
    const result = await verifyCertificateByCode(code, meta.ipAddress);
    return apiSuccess(result);
  } catch (error) {
    return handleApiError(error);
  }
}
