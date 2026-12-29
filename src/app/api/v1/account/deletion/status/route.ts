import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { getAccountDeletionStatus } from "@/modules/account-lifecycle/services/account-lifecycle.service";

export async function GET() {
  try {
    const actor = await requireAuth();
    const status = await getAccountDeletionStatus(actor);
    return apiSuccess(status, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
