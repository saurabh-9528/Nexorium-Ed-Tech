import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireAuth,
} from "@/modules/auth/services/auth-guard.service";
import { updateOwnProfileSchema } from "@/modules/users/schemas/users.schema";
import {
  getCurrentUserProfile,
  updateOwnProfile,
} from "@/modules/users/services/users.service";

export async function GET() {
  try {
    const ctx = await requireAuth();
    const profile = await getCurrentUserProfile(ctx.userId);
    return apiSuccess(profile);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireAuth();
    const body = await request.json();
    const input = updateOwnProfileSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const updated = await updateOwnProfile(ctx.userId, input, meta);
    return apiSuccess(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
