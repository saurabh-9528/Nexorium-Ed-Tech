import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireAuth,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { updateCourseSchema } from "@/modules/courses/schemas/courses.schema";
import {
  getCourseDetailBySlug,
  updateCourse,
} from "@/modules/courses/services/courses.service";

const uuidSchema = z.string().uuid();

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ courseId: string }> }
) {
  try {
    const { courseId: slugOrId } = await context.params;
    let viewer = null;
    try {
      viewer = await requireAuth();
    } catch {
      viewer = null;
    }

    const detail = await getCourseDetailBySlug(slugOrId, viewer);
    return apiSuccess(detail);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ courseId: string }> }
) {
  try {
    const actor = await requireRole(["instructor", "platform_admin", "super_admin"]);
    const courseId = uuidSchema.parse((await context.params).courseId);
    const body = await request.json();
    const input = updateCourseSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const updated = await updateCourse(actor, courseId, input, meta);
    return apiSuccess(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
