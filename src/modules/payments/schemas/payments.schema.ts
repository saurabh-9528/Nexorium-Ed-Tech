import { z } from "zod";

export const createPaymentOrderSchema = z
  .object({
    courseId: z.string().uuid("courseId must be a valid UUID."),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, "idempotencyKey must be at least 8 characters.")
      .max(128),
  })
  .strict();

export type CreatePaymentOrderInput = z.infer<typeof createPaymentOrderSchema>;
