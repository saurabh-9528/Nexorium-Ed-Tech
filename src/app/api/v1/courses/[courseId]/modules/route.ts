import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { createModuleSchema } from "@/modules/courses/schemas/courses.schema";
import { addCourseModule } from "@/modules/courses/services/courses.service";

const paramsSchema = z.object({ courseId: z.string().uuid() });

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ courseId: string }> }
) {
  try {
    const actor = await requireRole(["instructor", "platform_admin", "super_admin"]);
    const { courseId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = createModuleSchema.parse(body);
    const mod = await addCourseModule(actor, courseId, input);
    return apiSuccess(mod, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
