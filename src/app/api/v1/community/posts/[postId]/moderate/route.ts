import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import {
  extractRequestMeta,
  requireAuth,
} from "@/modules/auth/services/auth-guard.service";
import { moderatePostSchema } from "@/modules/community/schemas/community.schema";
import { moderatePost } from "@/modules/community/services/community.service";

const paramsSchema = z.object({ postId: z.string().uuid() });

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ postId: string }> }
) {
  try {
    const actor = await requireAuth();
    const { postId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const { action } = moderatePostSchema.parse(body);
    const meta = extractRequestMeta(request.headers);
    const updated = await moderatePost(actor, postId, action, meta);
    return apiSuccess(updated);
  } catch (error) {
    return handleApiError(error);
  }
}
