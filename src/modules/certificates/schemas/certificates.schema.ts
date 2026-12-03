import { z } from "zod";

export const issueCertificateSchema = z
  .object({
    courseId: z.string().uuid("courseId must be a valid UUID."),
    studentId: z.string().uuid("studentId must be a valid UUID.").optional(),
  })
  .strict();

export const revokeCertificateSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, "Revocation reason (minimum 5 characters) is required.")
      .max(500),
  })
  .strict();

export type IssueCertificateInput = z.infer<typeof issueCertificateSchema>;
export type RevokeCertificateInput = z.infer<typeof revokeCertificateSchema>;
