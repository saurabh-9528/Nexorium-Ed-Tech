import { NextRequest } from "next/server";
import { ApiError, apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { uploadStudentVerificationDoc } from "@/modules/students/services/students.service";

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireRole(["student"]);
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      throw new ApiError(400, "VALIDATION_ERROR", "Missing verification document file.");
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const meta = extractRequestMeta(request.headers);

    const updated = await uploadStudentVerificationDoc(
      ctx.userId,
      buffer,
      file.type,
      meta
    );
    return apiSuccess(updated, 200);
  } catch (error) {
    return handleApiError(error);
  }
}
