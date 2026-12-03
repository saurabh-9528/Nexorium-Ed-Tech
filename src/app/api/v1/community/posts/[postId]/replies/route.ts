import { NextRequest } from "next/server";
import { z } from "zod";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { createReplySchema } from "@/modules/community/schemas/community.schema";
import { replyToPost } from "@/modules/community/services/community.service";

const paramsSchema = z.object({ postId: z.string().uuid() });

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ postId: string }> }
) {
  try {
    const actor = await requireAuth();
    const { postId } = paramsSchema.parse(await context.params);
    const body = await request.json();
    const input = createReplySchema.parse(body);
    const reply = await replyToPost(actor, postId, input.body);
    return apiSuccess(reply, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
