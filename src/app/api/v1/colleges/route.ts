import { NextRequest } from "next/server";
import { ApiError, apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { getRateLimiter } from "@/shared/lib/rate-limit";
import { extractTrustedRequestMeta } from "@/shared/lib/request-meta";
import { searchCollegesQuerySchema } from "@/modules/colleges/schemas/colleges.schema";
import { searchColleges } from "@/modules/colleges/services/colleges.service";

export const COLLEGE_SEARCH_RATE_LIMIT_MAX_REQUESTS = 60;
export const COLLEGE_SEARCH_RATE_LIMIT_WINDOW_SECONDS = 60;

export async function GET(request: NextRequest) {
  try {
    const rawParams = Object.fromEntries(request.nextUrl.searchParams.entries());
    const filters = searchCollegesQuerySchema.parse(rawParams);

    const meta = extractTrustedRequestMeta(request.headers);
    const rateLimit = await getRateLimiter().check(
      `colleges:search:${meta.ipAddress ?? "unknown"}`,
      COLLEGE_SEARCH_RATE_LIMIT_MAX_REQUESTS,
      COLLEGE_SEARCH_RATE_LIMIT_WINDOW_SECONDS
    );
    if (!rateLimit.allowed) {
      throw new ApiError(
        429,
        "RATE_LIMITED",
        "Too many college search requests. Please try again later."
      );
    }

    const { items, total } = await searchColleges(filters);
    return apiSuccess(items, 200, {
      page: filters.page,
      limit: filters.limit,
      total,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
