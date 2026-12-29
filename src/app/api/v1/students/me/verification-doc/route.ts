import { NextRequest } from "next/server";
import { ApiError, apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { MAX_VERIFICATION_DOC_BYTES } from "@/shared/lib/file-validation";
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

    if (!file.name || file.name.trim().length === 0) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Verification document must include a valid filename."
      );
    }

    if (file.size === 0) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Empty files are not allowed. Please upload a valid document."
      );
    }

    if (file.size > MAX_VERIFICATION_DOC_BYTES) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "File size exceeds the maximum allowed limit of 5 MB."
      );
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
