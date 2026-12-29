import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireAuth,
} from "@/modules/auth/services/auth-guard.service";
import { requestDeletionSchema } from "@/modules/account-lifecycle/schemas/account-lifecycle.schema";
import { requestAccountDeletion } from "@/modules/account-lifecycle/services/account-lifecycle.service";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAuth();
    const body = await request.json();
    const input = requestDeletionSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const result = await requestAccountDeletion(actor, input, meta);
    return apiSuccess(result, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
