import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { verifyCheckoutPaymentSchema } from "@/modules/payments/schemas/payments.schema";
import { verifyCheckoutPayment } from "@/modules/payments/services/payments.service";

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireRole(["student"]);
    const body = await request.json();
    const input = verifyCheckoutPaymentSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const result = await verifyCheckoutPayment(ctx, input, meta);
    return apiSuccess(result, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
