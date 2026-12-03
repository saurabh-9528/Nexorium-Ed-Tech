import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireAuth,
} from "@/modules/auth/services/auth-guard.service";
import { createProjectSchema } from "@/modules/projects/schemas/projects.schema";
import {
  createProject,
  listProjects,
} from "@/modules/projects/services/projects.service";

export async function GET() {
  try {
    await requireAuth();
    const items = await listProjects();
    return apiSuccess(items);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAuth();
    const body = await request.json();
    const input = createProjectSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const created = await createProject(actor, input, meta);
    return apiSuccess(created, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
