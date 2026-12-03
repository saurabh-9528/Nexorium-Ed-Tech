import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { logoutUser } from "@/modules/auth/services/auth.service";
import { extractRequestMeta } from "@/modules/auth/services/auth-guard.service";

export async function POST(request: NextRequest) {
  try {
    const meta = extractRequestMeta(request.headers);
    const result = await logoutUser(meta);
    return apiSuccess(result, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
