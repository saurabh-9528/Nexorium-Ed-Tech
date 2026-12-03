import { NextRequest } from "next/server";
import { apiSuccess, handleApiError } from "@/shared/lib/api-response";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import {
  createPostSchema,
  listPostsQuerySchema,
} from "@/modules/community/schemas/community.schema";
import {
  createPost,
  listPosts,
} from "@/modules/community/services/community.service";

export async function GET(request: NextRequest) {
  try {
    const viewer = await requireAuth();
    const raw = Object.fromEntries(request.nextUrl.searchParams.entries());
    const filters = listPostsQuerySchema.parse(raw);
    const posts = await listPosts(viewer, filters);
    return apiSuccess(posts);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAuth();
    const body = await request.json();
    const input = createPostSchema.parse(body);
    const post = await createPost(actor, input);
    return apiSuccess(post, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
