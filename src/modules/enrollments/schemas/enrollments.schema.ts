import { z } from "zod";

export const createFreeEnrollmentSchema = z
  .object({
    courseId: z.string().uuid("courseId must be a valid UUID."),
  })
  .strict();

export type CreateFreeEnrollmentInput = z.infer<typeof createFreeEnrollmentSchema>;
