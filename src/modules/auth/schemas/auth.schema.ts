import { z } from "zod";

const INDIAN_MOBILE_REGEX = /^(?:\+91[\s-]?)?([6-9]\d{9})$/;

export const indianMobileSchema = z
  .string()
  .trim()
  .refine((val) => INDIAN_MOBILE_REGEX.test(val), {
    message: "Enter a valid 10-digit Indian mobile number (optionally prefixed with +91).",
  })
  .transform((val) => {
    const match = val.match(INDIAN_MOBILE_REGEX);
    const digits = match?.[1] ?? val;
    return `+91${digits}`;
  });

export const strongPasswordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters long.")
  .max(128, "Password must not exceed 128 characters.")
  .regex(/[A-Z]/, "Password must include at least one uppercase letter.")
  .regex(/[a-z]/, "Password must include at least one lowercase letter.")
  .regex(/[0-9]/, "Password must include at least one number.")
  .regex(/[^A-Za-z0-9]/, "Password must include at least one special character.");

export const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters.")
      .max(120, "Full name must not exceed 120 characters."),
    email: z.string().trim().toLowerCase().email("Enter a valid email address."),
    mobile: indianMobileSchema,
    password: strongPasswordSchema,
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Enter a valid email address."),
    password: z.string().min(1, "Password is required.").max(128),
  })
  .strict();

export const recoverPasswordSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  })
  .strict();

export const resendVerificationSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Enter a valid email address."),
  })
  .strict();

export const updatePasswordSchema = z
  .object({
    password: strongPasswordSchema,
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RecoverPasswordInput = z.infer<typeof recoverPasswordSchema>;
export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;
export type UpdatePasswordInput = z.infer<typeof updatePasswordSchema>;
