import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { createLessonSchema } from "@/modules/courses/schemas/courses.schema";
import { addCourseLesson } from "@/modules/courses/services/courses.service";

const paramsSchema = z.object({
  courseId: z.string().uuid(),
  moduleId: z.string().uuid(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ courseId: string; moduleId: string }> }
) {
  try {
    const actor = await requireRole(["instructor", "platform_admin", "super_admin"]);
    const { courseId, moduleId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = createLessonSchema.parse(body);
    const lesson = await addCourseLesson(actor, courseId, moduleId, input);
    return apiSuccess(lesson, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
