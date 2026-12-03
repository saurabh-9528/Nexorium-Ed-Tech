import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { updatePasswordSchema } from "@/modules/auth/schemas/auth.schema";
import { updatePassword } from "@/modules/auth/services/auth.service";
import {
  extractRequestMeta,
  requireAuth,
} from "@/modules/auth/services/auth-guard.service";

export async function POST(request: NextRequest) {
  try {
    await requireAuth();
    const body = await request.json();
    const input = updatePasswordSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const result = await updatePassword(input, meta);
    return apiSuccess(result, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
