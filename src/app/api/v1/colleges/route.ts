import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { searchCollegesQuerySchema } from "@/modules/colleges/schemas/colleges.schema";
import { searchColleges } from "@/modules/colleges/services/colleges.service";

export async function GET(request: NextRequest) {
  try {
    const rawParams = Object.fromEntries(request.nextUrl.searchParams.entries());
    const filters = searchCollegesQuerySchema.parse(rawParams);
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
