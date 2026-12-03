import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { registerSchema } from "@/modules/auth/schemas/auth.schema";
import { registerUser } from "@/modules/auth/services/auth.service";
import { extractRequestMeta } from "@/modules/auth/services/auth-guard.service";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const input = registerSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const result = await registerUser(input, meta);
    return apiSuccess(result, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
