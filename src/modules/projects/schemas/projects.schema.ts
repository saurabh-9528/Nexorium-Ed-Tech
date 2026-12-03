import { z } from "zod";

export const createProjectSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    description: z.string().trim().min(10).max(5000),
    domain: z.string().trim().min(2).max(100),
    difficulty: z.enum(["beginner", "intermediate", "advanced"]).default("intermediate"),
    maxTeamSize: z.coerce.number().int().min(1).max(10).default(4),
    mentorId: z.string().uuid().nullable().optional(),
    courseId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const createMilestoneSchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    description: z.string().trim().min(5).max(3000),
    dueAt: z.string().datetime().nullable().optional(),
  })
  .strict();

export const submitMilestoneSchema = z
  .object({
    submissionUrl: z
      .string()
      .trim()
      .url("Enter a valid URL.")
      .refine((url) => url.startsWith("https://"), {
        message: "Submission URL must use https://.",
      }),
  })
  .strict();

export const reviewMilestoneSchema = z
  .object({
    decision: z.enum(["approved", "changes_requested"]),
    feedback: z.string().trim().min(2).max(3000),
  })
  .strict();

export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type CreateMilestoneInput = z.infer<typeof createMilestoneSchema>;
export type SubmitMilestoneInput = z.infer<typeof submitMilestoneSchema>;
export type ReviewMilestoneInput = z.infer<typeof reviewMilestoneSchema>;
