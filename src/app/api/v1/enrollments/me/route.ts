import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { getMyEnrollments } from "@/modules/enrollments/services/enrollments.service";

export async function GET() {
  try {
    const ctx = await requireAuth();
    const enrollments = await getMyEnrollments(ctx.userId);
    return apiSuccess(enrollments);
  } catch (error) {
    return handleApiError(error);
  }
}
