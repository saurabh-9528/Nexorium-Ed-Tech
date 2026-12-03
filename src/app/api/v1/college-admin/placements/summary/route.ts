import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { getCollegePlacementSummary } from "@/modules/placements/services/placements.service";

const querySchema = z.object({
  collegeId: z.string().uuid().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const actor = await requireRole([
      "college_admin",
      "platform_admin",
      "super_admin",
    ]);
    const raw = Object.fromEntries(request.nextUrl.searchParams.entries());
    const { collegeId } = querySchema.parse(raw);
    const summary = await getCollegePlacementSummary(actor, collegeId);
    return apiSuccess(summary);
  } catch (error) {
    return handleApiError(error);
  }
}
