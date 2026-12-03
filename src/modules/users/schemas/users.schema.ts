import { z } from "zod";
import { indianMobileSchema } from "@/modules/auth/schemas/auth.schema";
import { ACCOUNT_STATUSES, APP_ROLES } from "@/modules/auth/types/auth.types";

export const updateOwnProfileSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must be at least 2 characters.")
      .max(120, "Full name must not exceed 120 characters.")
      .optional(),
    mobile: indianMobileSchema.optional(),
  })
  .strict()
  .refine((data) => data.fullName !== undefined || data.mobile !== undefined, {
    message: "Provide at least one field (fullName or mobile) to update.",
  });

export const adminUpdateUserStatusSchema = z
  .object({
    status: z.enum(ACCOUNT_STATUSES),
    reason: z
      .string()
      .trim()
      .min(5, "A concise reason (minimum 5 characters) is required.")
      .max(500),
  })
  .strict();

export const adminAssignRoleSchema = z
  .object({
    role: z.enum(APP_ROLES),
    collegeId: z.string().uuid("collegeId must be a valid UUID.").nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.role === "college_admin" && !val.collegeId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["collegeId"],
        message: "collegeId is required when assigning the college_admin role.",
      });
    }
    if (val.role !== "college_admin" && val.collegeId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["collegeId"],
        message: "collegeId must be null unless role is college_admin.",
      });
    }
  });

export type UpdateOwnProfileInput = z.infer<typeof updateOwnProfileSchema>;
export type AdminUpdateUserStatusInput = z.infer<typeof adminUpdateUserStatusSchema>;
export type AdminAssignRoleInput = z.infer<typeof adminAssignRoleSchema>;
