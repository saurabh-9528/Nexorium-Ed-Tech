import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { getMyCertificates } from "@/modules/certificates/services/certificates.service";

export async function GET() {
  try {
    const ctx = await requireAuth();
    const certs = await getMyCertificates(ctx.userId);
    return apiSuccess(certs);
  } catch (error) {
    return handleApiError(error);
  }
}
