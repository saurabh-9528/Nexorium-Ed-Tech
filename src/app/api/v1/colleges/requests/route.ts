import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireAuth,
} from "@/modules/auth/services/auth-guard.service";
import { createCollegeAdditionRequestSchema } from "@/modules/colleges/schemas/colleges.schema";
import { submitCollegeAdditionRequest } from "@/modules/colleges/services/colleges.service";

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireAuth();
    const body = await request.json();
    const input = createCollegeAdditionRequestSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const created = await submitCollegeAdditionRequest(ctx.userId, input, meta);
    return apiSuccess(created, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
