import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { getMyStudentProfile } from "@/modules/students/services/students.service";

export async function GET() {
  try {
    const ctx = await requireRole(["student"]);
    const profile = await getMyStudentProfile(ctx.userId);
    return apiSuccess(profile);
  } catch (error) {
    return handleApiError(error);
  }
}
