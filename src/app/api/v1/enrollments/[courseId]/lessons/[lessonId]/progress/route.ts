import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import {
  getLessonPlaybackProgress,
  saveLessonPlaybackPosition,
} from "@/modules/enrollments/services/enrollments.service";

const paramsSchema = z.object({
  courseId: z.string().uuid(),
  lessonId: z.string().uuid(),
});

const saveProgressSchema = z
  .object({
    positionSeconds: z.number().finite().min(0).max(86400),
  })
  .strict();

const NO_STORE_HEADERS = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
} as const;

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ courseId: string; lessonId: string }> }
) {
  try {
    const actor = await requireAuth();
    const { courseId, lessonId } = paramsSchema.parse(await context.params);
    const progress = await getLessonPlaybackProgress(actor.userId, courseId, lessonId);
    const response = apiSuccess(progress, 200);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  } catch (error) {
    const response = handleApiError(error);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  }
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ courseId: string; lessonId: string }> }
) {
  try {
    const actor = await requireAuth();
    const { courseId, lessonId } = paramsSchema.parse(await context.params);
    const body = saveProgressSchema.parse(await request.json());
    const saved = await saveLessonPlaybackPosition(
      actor.userId,
      courseId,
      lessonId,
      body.positionSeconds
    );
    const response = apiSuccess(saved, 200);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  } catch (error) {
    const response = handleApiError(error);
    Object.entries(NO_STORE_HEADERS).forEach(([k, v]) => response.headers.set(k, v));
    return response;
  }
}
