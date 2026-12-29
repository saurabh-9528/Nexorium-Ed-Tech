import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { extractRequestMeta } from "@/modules/auth/services/auth-guard.service";
import { recoverAccountSchema } from "@/modules/account-lifecycle/schemas/account-lifecycle.schema";
import { recoverAccount } from "@/modules/account-lifecycle/services/account-lifecycle.service";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const input = recoverAccountSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const result = await recoverAccount(input, meta);
    return apiSuccess(result, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
