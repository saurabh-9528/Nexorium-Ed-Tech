import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { submitAssignmentSchema } from "@/modules/assessments/schemas/assessments.schema";
import { submitAssignment } from "@/modules/assessments/services/assessments.service";

const paramsSchema = z.object({ assignmentId: z.string().uuid() });

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ assignmentId: string }> }
) {
  try {
    const actor = await requireRole(["student"]);
    const { assignmentId } = paramsSchema.parse(await context.params);
    const meta = extractRequestMeta(request.headers);
    const contentType = request.headers.get("content-type") ?? "";

    let submissionText: string | null = null;
    let optionalFile: { buffer: Buffer; mimeType: string } | null = null;

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const rawText = formData.get("submissionText");
      submissionText = typeof rawText === "string" && rawText.trim() ? rawText : null;

      const file = formData.get("file");
      if (file instanceof File && file.size > 0) {
        const arrayBuf = await file.arrayBuffer();
        optionalFile = {
          buffer: Buffer.from(arrayBuf),
          mimeType: file.type,
        };
      }
    } else {
      const body = await request.json();
      const parsed = submitAssignmentSchema.parse(body);
      submissionText = parsed.submissionText ?? null;
    }

    const input = submitAssignmentSchema.parse({ submissionText });
    const saved = await submitAssignment(
      actor,
      assignmentId,
      input,
      meta,
      optionalFile
    );
    return apiSuccess(saved, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
