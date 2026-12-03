import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireAuth,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { createOpportunitySchema } from "@/modules/internships/schemas/internships.schema";
import {
  createOpportunity,
  listOpportunitiesForViewer,
} from "@/modules/internships/services/internships.service";

export async function GET() {
  try {
    const viewer = await requireAuth();
    const items = await listOpportunitiesForViewer(viewer, "internship");
    return apiSuccess(items);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireRole(["partner", "platform_admin", "super_admin"]);
    const body = await request.json();
    const input = createOpportunitySchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const created = await createOpportunity(actor, "internship", input, meta);
    return apiSuccess(created, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
