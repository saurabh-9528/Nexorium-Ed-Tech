import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { markLessonComplete } from "@/modules/enrollments/services/enrollments.service";

const paramsSchema = z.object({
  courseId: z.string().uuid(),
  lessonId: z.string().uuid(),
});

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ courseId: string; lessonId: string }> }
) {
  try {
    const ctx = await requireAuth();
    const { courseId, lessonId } = paramsSchema.parse(await context.params);
    const updated = await markLessonComplete(ctx.userId, courseId, lessonId);
    return apiSuccess(updated, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
