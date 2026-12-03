import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { gradeSubmissionSchema } from "@/modules/assessments/schemas/assessments.schema";
import { gradeSubmission } from "@/modules/assessments/services/assessments.service";

const paramsSchema = z.object({ submissionId: z.string().uuid() });

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ submissionId: string }> }
) {
  try {
    const actor = await requireRole([
      "instructor",
      "mentor",
      "platform_admin",
      "super_admin",
    ]);
    const { submissionId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = gradeSubmissionSchema.parse(body);
    const meta = extractRequestMeta(request.headers);

    const graded = await gradeSubmission(actor, submissionId, input, meta);
    return apiSuccess(graded);
  } catch (error) {
    return handleApiError(error);
  }
}
