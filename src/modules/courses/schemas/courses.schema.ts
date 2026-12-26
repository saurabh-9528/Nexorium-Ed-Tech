import { z } from "zod";

export const courseLevelSchema = z.enum(["beginner", "intermediate", "advanced"]);
export const courseStatusSchema = z.enum(["draft", "published", "archived"]);
export const lessonContentTypeSchema = z.enum(["video", "article", "resource"]);

export const listCoursesQuerySchema = z
  .object({
    q: z.string().trim().max(200).optional(),
    level: courseLevelSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const createCourseSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9-]+$/, "Slug may contain only lowercase letters, numbers, and hyphens.")
      .min(3)
      .max(120),
    subtitle: z.string().trim().max(300).optional(),
    description: z.string().trim().min(10).max(5000),
    level: courseLevelSchema.default("beginner"),
    pricePaise: z.coerce.number().int().min(0).default(0),
    requiresVerifiedStudent: z.boolean().default(true),
    status: courseStatusSchema.default("draft"),
  })
  .strict();

export const updateCourseSchema = z
  .object({
    title: z.string().trim().min(3).max(200).optional(),
    subtitle: z.string().trim().max(300).nullable().optional(),
    description: z.string().trim().min(10).max(5000).optional(),
    level: courseLevelSchema.optional(),
    pricePaise: z.coerce.number().int().min(0).optional(),
    requiresVerifiedStudent: z.boolean().optional(),
    status: courseStatusSchema.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, {
    message: "Provide at least one field to update.",
  });

export const createModuleSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    sortOrder: z.coerce.number().int().min(1).default(1),
  })
  .strict();

export const createLessonSchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    contentType: lessonContentTypeSchema,
    markdownContent: z.string().max(50000).nullable().optional(),
    muxPlaybackId: z.string().trim().max(200).nullable().optional(),
    isFreePreview: z.boolean().default(false),
    durationSeconds: z.coerce.number().int().min(0).default(0),
    sortOrder: z.coerce.number().int().min(1).default(1),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.contentType === "video") {
      const playbackId = val.muxPlaybackId?.trim() ?? "";
      if (!playbackId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["muxPlaybackId"],
          message: "Mux playback ID is required for video lessons.",
        });
        return;
      }
      if (
        /^https?:\/\//i.test(playbackId) ||
        playbackId.includes("?token=") ||
        playbackId.includes(".m3u8")
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["muxPlaybackId"],
          message:
            "Enter the Mux playback ID only, not a URL or temporary signed token.",
        });
      }
    }
  });

export type ListCoursesQuery = z.infer<typeof listCoursesQuerySchema>;
export type CreateCourseInput = z.infer<typeof createCourseSchema>;
export type UpdateCourseInput = z.infer<typeof updateCourseSchema>;
export type CreateModuleInput = z.infer<typeof createModuleSchema>;
export type CreateLessonInput = z.infer<typeof createLessonSchema>;
