import { z } from "zod";

export const communityCategorySchema = z.enum([
  "general",
  "course_qa",
  "career",
  "project_showcase",
  "announcement",
]);

export const listPostsQuerySchema = z
  .object({
    category: communityCategorySchema.optional(),
    courseId: z.string().uuid().optional(),
  })
  .strict();

export const createPostSchema = z
  .object({
    courseId: z.string().uuid().nullable().optional(),
    category: communityCategorySchema.default("general"),
    title: z.string().trim().min(3).max(200),
    body: z.string().trim().min(5).max(10000),
  })
  .strict();

export const createReplySchema = z
  .object({
    body: z.string().trim().min(2).max(5000),
  })
  .strict();

export const moderatePostSchema = z
  .object({
    action: z.enum(["hide", "restore", "pin", "unpin", "lock", "unlock"]),
  })
  .strict();

export type ListPostsQuery = z.infer<typeof listPostsQuerySchema>;
export type CreatePostInput = z.infer<typeof createPostSchema>;
export type CreateReplyInput = z.infer<typeof createReplySchema>;
export type ModeratePostInput = z.infer<typeof moderatePostSchema>;
