import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { studentAcademicsSchema } from "@/modules/students/schemas/students.schema";
import { resubmitStudentVerification } from "@/modules/students/services/students.service";

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireRole(["student"]);
    const body = await request.json();
    const input = studentAcademicsSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const updated = await resubmitStudentVerification(
      ctx.userId,
      ctx.email,
      input,
      meta
    );
    return apiSuccess(updated, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
