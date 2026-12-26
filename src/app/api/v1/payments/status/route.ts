import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { paymentStatusQuerySchema } from "@/modules/payments/schemas/payments.schema";
import { getPaymentStatus } from "@/modules/payments/services/payments.service";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireRole(["student"]);
    const gatewayOrderId = request.nextUrl.searchParams.get("gatewayOrderId") ?? "";
    const query = paymentStatusQuerySchema.parse({ gatewayOrderId });
    const result = await getPaymentStatus(ctx, query.gatewayOrderId);
    return apiSuccess(result, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
