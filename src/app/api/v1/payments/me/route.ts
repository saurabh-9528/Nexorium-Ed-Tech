import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { getMyPaymentOrders } from "@/modules/payments/services/payments.service";

export async function GET() {
  try {
    const ctx = await requireAuth();
    const orders = await getMyPaymentOrders(ctx.userId);
    return apiSuccess(orders);
  } catch (error) {
    return handleApiError(error);
  }
}
