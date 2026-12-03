import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { studentAcademicsSchema } from "@/modules/students/schemas/students.schema";
import { saveStudentAcademics } from "@/modules/students/services/students.service";

export async function PUT(request: NextRequest) {
  try {
    const ctx = await requireRole(["student"]);
    const body = await request.json();
    const input = studentAcademicsSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const saved = await saveStudentAcademics(ctx.userId, ctx.email, input, meta);
    return apiSuccess(saved, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
