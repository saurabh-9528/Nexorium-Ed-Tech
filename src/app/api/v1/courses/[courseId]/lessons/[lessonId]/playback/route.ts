import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, ApiError, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import { getLessonPlaybackAccess } from "@/modules/courses/services/courses.service";

const paramsSchema = z.object({
  courseId: z.string().uuid("courseId must be a valid UUID."),
  lessonId: z.string().uuid("lessonId must be a valid UUID."),
});

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
} as const;

async function resolveOptionalViewer(): Promise<AuthenticatedContext | null> {
  try {
    return await requireAuth();
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 401) {
      return null;
    }
    throw err;
  }
}

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ courseId: string; lessonId: string }> }
) {
  try {
    const rawParams = await context.params;
    const { courseId, lessonId } = paramsSchema.parse(rawParams);
    const viewer = await resolveOptionalViewer();

    const playback = await getLessonPlaybackAccess(courseId, lessonId, viewer);
    const response = apiSuccess(playback, 200);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  } catch (error) {
    const response = handleApiError(error);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  }
}
