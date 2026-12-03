import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { createFreeEnrollmentSchema } from "@/modules/enrollments/schemas/enrollments.schema";
import { enrollInFreeCourse } from "@/modules/enrollments/services/enrollments.service";

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireRole(["student"]);
    const body = await request.json();
    const { courseId } = createFreeEnrollmentSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const enrollment = await enrollInFreeCourse(ctx, courseId, meta);
    return apiSuccess(enrollment, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
