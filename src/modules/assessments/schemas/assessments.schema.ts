import { z } from "zod";

export const createAssignmentSchema = z
  .object({
    moduleId: z.string().uuid().nullable().optional(),
    title: z.string().trim().min(3).max(200),
    instructions: z.string().trim().min(5).max(10000),
    dueAt: z.string().datetime({ offset: true }).nullable().optional(),
    maxScore: z.coerce.number().int().min(1).max(1000).default(100),
    allowFileUpload: z.boolean().default(true),
  })
  .strict();

export const submitAssignmentSchema = z
  .object({
    submissionText: z.string().trim().max(20000).nullable().optional(),
  })
  .strict();

export const gradeSubmissionSchema = z
  .object({
    status: z.enum(["graded", "resubmission_requested"]),
    score: z.coerce.number().int().min(0).nullable().optional(),
    feedback: z.string().trim().min(2).max(5000),
    /** Optional optimistic concurrency token (last viewed submission.submittedAt). */
    expectedSubmittedAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.status === "graded" && (val.score === undefined || val.score === null)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["score"],
        message: "score is required when grading a submission.",
      });
    }
  });

export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;
export type SubmitAssignmentInput = z.infer<typeof submitAssignmentSchema>;
export type GradeSubmissionInput = z.infer<typeof gradeSubmissionSchema>;
