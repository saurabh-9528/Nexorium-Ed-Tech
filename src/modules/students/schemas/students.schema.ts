import { z } from "zod";

export const registrationCategorySchema = z.enum([
  "partner_college",
  "non_partner_college",
  "unlisted_college",
]);

export const studentAcademicsSchema = z
  .object({
    registrationCategory: registrationCategorySchema,
    state: z.string().trim().min(2, "State is required.").max(100),
    district: z.string().trim().min(2, "District is required.").max(100),
    universityName: z
      .string()
      .trim()
      .max(250)
      .nullable()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : null)),
    collegeId: z.string().uuid("collegeId must be a valid UUID.").nullable().optional(),
    collegeAdditionRequestId: z
      .string()
      .uuid("collegeAdditionRequestId must be a valid UUID.")
      .nullable()
      .optional(),
    collegeNameSnapshot: z.string().trim().min(2).max(250).optional(),
    degree: z.string().trim().min(2, "Degree is required.").max(100),
    courseName: z.string().trim().min(2, "Course name is required.").max(150),
    department: z.string().trim().min(1, "Department is required.").max(150),
    academicYear: z.coerce.number().int().min(1).max(6),
    semester: z.coerce.number().int().min(1).max(12),
    rollNumber: z.string().trim().min(1, "Roll number is required.").max(64),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (
      (val.registrationCategory === "partner_college" ||
        val.registrationCategory === "non_partner_college") &&
      !val.collegeId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["collegeId"],
        message: "collegeId is required for partner and non-partner college registration.",
      });
    }
    if (val.registrationCategory === "unlisted_college" && !val.collegeNameSnapshot) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["collegeNameSnapshot"],
        message: "collegeNameSnapshot is required for unlisted college registration.",
      });
    }
    if (
      val.registrationCategory === "unlisted_college" &&
      (!val.universityName || val.universityName.length < 2)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["universityName"],
        message: "University name is required.",
      });
    }
  });

export const reviewStudentVerificationSchema = z
  .object({
    decision: z.enum(["verified", "rejected"]),
    rejectionReason: z.string().trim().max(1000).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.decision === "rejected" && (!val.rejectionReason || val.rejectionReason.length < 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["rejectionReason"],
        message: "A rejectionReason (minimum 5 characters) is required when rejecting.",
      });
    }
  });

export type StudentAcademicsInput = z.infer<typeof studentAcademicsSchema>;
export type ReviewStudentVerificationInput = z.infer<
  typeof reviewStudentVerificationSchema
>;
