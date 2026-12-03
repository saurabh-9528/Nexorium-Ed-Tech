import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { revokeCertificateSchema } from "@/modules/certificates/schemas/certificates.schema";
import { revokeCertificate } from "@/modules/certificates/services/certificates.service";

const paramsSchema = z.object({ certificateId: z.string().uuid() });

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ certificateId: string }> }
) {
  try {
    const actor = await requireRole(["platform_admin", "super_admin"]);
    const { certificateId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = revokeCertificateSchema.parse(body);
    const meta = extractRequestMeta(request.headers);

    const revoked = await revokeCertificate(
      actor,
      certificateId,
      input.reason,
      meta
    );
    return apiSuccess(revoked);
  } catch (error) {
    return handleApiError(error);
  }
}
