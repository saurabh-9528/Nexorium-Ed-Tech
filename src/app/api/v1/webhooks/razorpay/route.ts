import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { extractRequestMeta } from "@/modules/auth/services/auth-guard.service";
import { handleRazorpayWebhook } from "@/modules/payments/services/payments.service";

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("x-razorpay-signature") ?? "";
    const meta = extractRequestMeta(request.headers);
    const result = await handleRazorpayWebhook(rawBody, signature, meta);
    return apiSuccess(result, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
