import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { loginSchema } from "@/modules/auth/schemas/auth.schema";
import { loginUser } from "@/modules/auth/services/auth.service";
import { extractRequestMeta } from "@/modules/auth/services/auth-guard.service";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const input = loginSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const result = await loginUser(input, meta);
    return apiSuccess(result, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
