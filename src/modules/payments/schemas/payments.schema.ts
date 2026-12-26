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

export const verifyCheckoutPaymentSchema = z
  .object({
    gatewayOrderId: z.string().trim().max(64).regex(/^order_[A-Za-z0-9]+$/),
    gatewayPaymentId: z.string().trim().max(64).regex(/^pay_[A-Za-z0-9]+$/),
    razorpaySignature: z
      .string()
      .trim()
      .regex(/^[a-fA-F0-9]{64}$/, "razorpaySignature must be a 64-character hex digest."),
  })
  .strict();

export type VerifyCheckoutPaymentInputType = z.infer<typeof verifyCheckoutPaymentSchema>;

export const paymentStatusQuerySchema = z
  .object({
    gatewayOrderId: z.string().trim().max(64).regex(/^order_[A-Za-z0-9]+$/),
  })
  .strict();

export type PaymentStatusQuery = z.infer<typeof paymentStatusQuerySchema>;
