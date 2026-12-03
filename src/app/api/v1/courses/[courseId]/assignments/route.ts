import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireAuth,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { createAssignmentSchema } from "@/modules/assessments/schemas/assessments.schema";
import {
  createAssignment,
  listCourseAssignments,
} from "@/modules/assessments/services/assessments.service";

const paramsSchema = z.object({ courseId: z.string().uuid() });

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ courseId: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { courseId } = paramsSchema.parse(await context.params);
    const items = await listCourseAssignments(ctx, courseId);
    return apiSuccess(items);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ courseId: string }> }
) {
  try {
    const actor = await requireRole(["instructor", "platform_admin", "super_admin"]);
    const { courseId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = createAssignmentSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const created = await createAssignment(actor, courseId, input, meta);
    return apiSuccess(created, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
