import { z } from "zod";

export const requestDeletionSchema = z
  .object({
    confirm: z.literal(true, "Explicit confirmation (confirm: true) is required."),
    confirmEmail: z.string().trim().email("Provide your account email to confirm."),
    reason: z.string().trim().min(5).max(500).optional(),
  })
  .strict();

export const requestRecoverySchema = z
  .object({
    email: z.string().trim().email("Provide a valid email address."),
  })
  .strict();

export const recoverAccountSchema = z
  .object({
    token: z.string().trim().min(32, "Invalid recovery token.").max(256),
  })
  .strict();

export const rejectDeletionSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(5, "A concise rejection reason (minimum 5 characters) is required.")
      .max(500),
  })
  .strict();

export type RequestDeletionInput = z.infer<typeof requestDeletionSchema>;
export type RequestRecoveryInput = z.infer<typeof requestRecoverySchema>;
export type RecoverAccountInput = z.infer<typeof recoverAccountSchema>;
export type RejectDeletionInput = z.infer<typeof rejectDeletionSchema>;
