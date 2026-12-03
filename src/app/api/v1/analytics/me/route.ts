import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { analyticsQuerySchema } from "@/modules/analytics/schemas/analytics.schema";
import { getAnalyticsForActor } from "@/modules/analytics/services/analytics.service";

export async function GET(request: NextRequest) {
  try {
    const actor = await requireAuth();
    const raw = Object.fromEntries(request.nextUrl.searchParams.entries());
    const { collegeId } = analyticsQuerySchema.parse(raw);
    const data = await getAnalyticsForActor(actor, collegeId);
    return apiSuccess(data);
  } catch (error) {
    return handleApiError(error);
  }
}
