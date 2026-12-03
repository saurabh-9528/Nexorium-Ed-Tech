import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  CommunityCategory,
  CommunityItemStatus,
  CommunityPostDTO,
  CommunityReplyDTO,
} from "@/modules/community/types/community.types";
import type {
  CreatePostInput,
  ListPostsQuery,
} from "@/modules/community/schemas/community.schema";

function mapPostRow(row: Record<string, unknown>): CommunityPostDTO {
  return {
    id: row.id as string,
    authorId: row.author_id as string,
    courseId: (row.course_id as string | null) ?? null,
    category: row.category as CommunityCategory,
    title: row.title as string,
    body: row.body as string,
    isPinned: Boolean(row.is_pinned),
    isLocked: Boolean(row.is_locked),
    status: row.status as CommunityItemStatus,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function mapReplyRow(row: Record<string, unknown>): CommunityReplyDTO {
  return {
    id: row.id as string,
    postId: row.post_id as string,
    authorId: row.author_id as string,
    body: row.body as string,
    isAcceptedAnswer: Boolean(row.is_accepted_answer),
    status: row.status as CommunityItemStatus,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export interface CommunityRepository {
  hasCourseAccess(courseId: string, userId: string): Promise<boolean>;
  getCourseInstructorId(courseId: string): Promise<string | null>;
  listPosts(
    filters: ListPostsQuery,
    includeHidden: boolean
  ): Promise<CommunityPostDTO[]>;
  getPostById(postId: string): Promise<CommunityPostDTO | null>;
  listRepliesForPost(
    postId: string,
    includeHidden: boolean
  ): Promise<CommunityReplyDTO[]>;
  createPost(authorId: string, input: CreatePostInput): Promise<CommunityPostDTO>;
  createReply(
    postId: string,
    authorId: string,
    body: string
  ): Promise<CommunityReplyDTO>;
  updatePostModeration(
    postId: string,
    fields: Partial<{
      status: CommunityItemStatus;
      isPinned: boolean;
      isLocked: boolean;
    }>
  ): Promise<CommunityPostDTO>;
}

export class SupabaseCommunityRepository implements CommunityRepository {
  async hasCourseAccess(courseId: string, userId: string): Promise<boolean> {
    const admin = getSupabaseAdminClient();
    const { data: course } = await admin
      .from("courses")
      .select("instructor_id")
      .eq("id", courseId)
      .maybeSingle();

    if (course?.instructor_id === userId) return true;

    const { data: enrollment } = await admin
      .from("enrollments")
      .select("id")
      .eq("course_id", courseId)
      .eq("student_id", userId)
      .in("status", ["active", "completed"])
      .maybeSingle();

    return Boolean(enrollment);
  }

  async getCourseInstructorId(courseId: string): Promise<string | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("courses")
      .select("instructor_id")
      .eq("id", courseId)
      .maybeSingle();

    return (data?.instructor_id as string | undefined) ?? null;
  }

  async listPosts(
    filters: ListPostsQuery,
    includeHidden: boolean
  ): Promise<CommunityPostDTO[]> {
    const admin = getSupabaseAdminClient();
    let query = admin.from("community_posts").select("*");

    if (!includeHidden) {
      query = query.eq("status", "active");
    } else {
      query = query.neq("status", "deleted");
    }

    if (filters.category) {
      query = query.eq("category", filters.category);
    }
    if (filters.courseId) {
      query = query.eq("course_id", filters.courseId);
    } else {
      query = query.is("course_id", null);
    }

    const { data, error } = await query
      .order("is_pinned", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(50);

    if (error) {
      throw new Error(`Failed to list community posts: ${error.message}`);
    }
    return (data ?? []).map((r) => mapPostRow(r as Record<string, unknown>));
  }

  async getPostById(postId: string): Promise<CommunityPostDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("community_posts")
      .select("*")
      .eq("id", postId)
      .maybeSingle();

    return data ? mapPostRow(data as Record<string, unknown>) : null;
  }

  async listRepliesForPost(
    postId: string,
    includeHidden: boolean
  ): Promise<CommunityReplyDTO[]> {
    const admin = getSupabaseAdminClient();
    let query = admin
      .from("community_replies")
      .select("*")
      .eq("post_id", postId);

    if (!includeHidden) {
      query = query.eq("status", "active");
    }

    const { data, error } = await query.order("created_at", { ascending: true });
    if (error) {
      throw new Error(`Failed to list replies: ${error.message}`);
    }
    return (data ?? []).map((r) => mapReplyRow(r as Record<string, unknown>));
  }

  async createPost(
    authorId: string,
    input: CreatePostInput
  ): Promise<CommunityPostDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("community_posts")
      .insert({
        author_id: authorId,
        course_id: input.courseId ?? null,
        category: input.category,
        title: input.title,
        body: input.body,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create post: ${error?.message ?? "unknown"}`);
    }
    return mapPostRow(data as Record<string, unknown>);
  }

  async createReply(
    postId: string,
    authorId: string,
    body: string
  ): Promise<CommunityReplyDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("community_replies")
      .insert({
        post_id: postId,
        author_id: authorId,
        body,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create reply: ${error?.message ?? "unknown"}`);
    }
    return mapReplyRow(data as Record<string, unknown>);
  }

  async updatePostModeration(
    postId: string,
    fields: Partial<{
      status: CommunityItemStatus;
      isPinned: boolean;
      isLocked: boolean;
    }>
  ): Promise<CommunityPostDTO> {
    const admin = getSupabaseAdminClient();
    const payload: Record<string, unknown> = {};
    if (fields.status !== undefined) payload.status = fields.status;
    if (fields.isPinned !== undefined) payload.is_pinned = fields.isPinned;
    if (fields.isLocked !== undefined) payload.is_locked = fields.isLocked;

    const { data, error } = await admin
      .from("community_posts")
      .update(payload)
      .eq("id", postId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to moderate post: ${error?.message ?? "unknown"}`);
    }
    return mapPostRow(data as Record<string, unknown>);
  }
}

export const defaultCommunityRepository = new SupabaseCommunityRepository();
