import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireAuth,
} from "@/modules/auth/services/auth-guard.service";
import { issueCertificateSchema } from "@/modules/certificates/schemas/certificates.schema";
import { issueCourseCertificate } from "@/modules/certificates/services/certificates.service";

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAuth();
    const body = await request.json();
    const input = issueCertificateSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const targetStudentId = input.studentId ?? actor.userId;

    const cert = await issueCourseCertificate(
      actor,
      targetStudentId,
      input.courseId,
      meta
    );
    return apiSuccess(cert, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
