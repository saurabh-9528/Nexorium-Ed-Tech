import { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireRole,
} from "@/modules/auth/services/auth-guard.service";
import { applyOpportunitySchema } from "@/modules/internships/schemas/internships.schema";
import { applyToOpportunity } from "@/modules/internships/services/internships.service";

const paramsSchema = z.object({ opportunityId: z.string().uuid() });

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ opportunityId: string }> }
) {
  try {
    const actor = await requireRole(["student"]);
    const { opportunityId } = paramsSchema.parse(await context.params);
    const formData = await request.formData();
    const resume = formData.get("resume");
    if (!(resume instanceof File)) {
      throw new ApiError(400, "VALIDATION_ERROR", "PDF resume file is required.");
    }

    const rawCoverNote = formData.get("coverNote");
    const parsed = applyOpportunitySchema.parse({
      coverNote:
        typeof rawCoverNote === "string" && rawCoverNote.trim()
          ? rawCoverNote.trim()
          : null,
    });

    const buffer = Buffer.from(await resume.arrayBuffer());
    const meta = extractRequestMeta(request.headers);

    const created = await applyToOpportunity(
      actor,
      opportunityId,
      "internship",
      { buffer, mimeType: resume.type },
      parsed.coverNote ?? null,
      meta
    );
    return apiSuccess(created, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
