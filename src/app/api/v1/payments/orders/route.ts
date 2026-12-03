import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { createPaymentOrderSchema } from "@/modules/payments/schemas/payments.schema";
import { createCoursePaymentOrder } from "@/modules/payments/services/payments.service";

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireRole(["student"]);
    const body = await request.json();
    const input = createPaymentOrderSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const order = await createCoursePaymentOrder(ctx, input, meta);
    return apiSuccess(order, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
