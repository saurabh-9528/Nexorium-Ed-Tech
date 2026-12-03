import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { listCollegeAdditionRequests } from "@/modules/colleges/services/colleges.service";

const querySchema = z.object({
  status: z.enum(["pending", "approved", "rejected", "merged"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export async function GET(request: NextRequest) {
  try {
    const actor = await requireRole(["platform_admin", "super_admin"]);
    const rawParams = Object.fromEntries(request.nextUrl.searchParams.entries());
    const query = querySchema.parse(rawParams);
    const { items, total } = await listCollegeAdditionRequests(
      actor,
      query.status,
      query.page,
      query.limit
    );
    return apiSuccess(items, 200, {
      page: query.page,
      limit: query.limit,
      total,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
