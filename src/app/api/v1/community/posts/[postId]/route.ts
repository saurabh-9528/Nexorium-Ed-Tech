import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { getPostWithReplies } from "@/modules/community/services/community.service";

const paramsSchema = z.object({ postId: z.string().uuid() });

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ postId: string }> }
) {
  try {
    const viewer = await requireAuth();
    const { postId } = paramsSchema.parse(await context.params);
    const detail = await getPostWithReplies(viewer, postId);
    return apiSuccess(detail);
  } catch (error) {
    return handleApiError(error);
  }
}
