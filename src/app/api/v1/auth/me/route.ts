import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";

export async function GET() {
  try {
    const ctx = await requireAuth();
    return apiSuccess({
      userId: ctx.userId,
      email: ctx.email,
      profile: ctx.profile,
      activeRoles: ctx.activeRoles,
      roles: ctx.roles,
      partnerCollegeId: ctx.partnerCollegeId,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
