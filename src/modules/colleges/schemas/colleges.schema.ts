import { z } from "zod";

export const MAX_COLLEGE_SEARCH_PAGE = 1000;
export const MAX_COLLEGE_SEARCH_LIMIT = 50;

export const searchCollegesQuerySchema = z
  .object({
    state: z.string().trim().max(100).optional(),
    district: z.string().trim().max(100).optional(),
    city: z.string().trim().max(100).optional(),
    universityName: z.string().trim().max(200).optional(),
    institutionCategory: z.enum(["college", "university", "standalone"]).optional(),
    institutionType: z.string().trim().max(120).optional(),
    managementType: z.string().trim().max(120).optional(),
    q: z.string().trim().max(200).optional(),
    isPartner: z
      .enum(["true", "false"])
      .transform((v) => v === "true")
      .optional(),
    page: z.coerce
      .number()
      .int()
      .min(1)
      .max(MAX_COLLEGE_SEARCH_PAGE)
      .default(1),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(MAX_COLLEGE_SEARCH_LIMIT)
      .default(20),
  })
  .strict();

export const createCollegeAdditionRequestSchema = z
  .object({
    collegeName: z
      .string()
      .trim()
      .min(3, "College name must be at least 3 characters.")
      .max(250),
    universityName: z
      .string()
      .trim()
      .min(3, "University name must be at least 3 characters.")
      .max(250),
    state: z.string().trim().min(2, "State is required.").max(100),
    district: z.string().trim().min(2, "District is required.").max(100),
    websiteUrl: z
      .string()
      .trim()
      .url("Enter a valid official college website URL.")
      .optional()
      .or(z.literal("")),
    aisheCode: z.string().trim().max(32).optional(),
  })
  .strict();

export const reviewCollegeAdditionRequestSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    reviewerNotes: z.string().trim().max(1000).optional(),
    emailDomain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Invalid email domain format.")
      .optional(),
    isPartner: z.boolean().default(false),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.decision === "rejected" && !val.reviewerNotes) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reviewerNotes"],
        message: "reviewerNotes (rejection reason) is required when rejecting a request.",
      });
    }
  });

export const approvedStudentEntrySchema = z
  .object({
    rollNumber: z.string().trim().min(1).max(64),
    studentEmail: z.string().trim().toLowerCase().email().optional(),
    academicYear: z.coerce.number().int().min(1).max(6).optional(),
  })
  .strict();

export const uploadApprovedRosterSchema = z
  .object({
    entries: z
      .array(approvedStudentEntrySchema)
      .min(1, "At least one student entry is required.")
      .max(500, "Maximum 500 entries per batch."),
  })
  .strict();

export type SearchCollegesQuery = z.infer<typeof searchCollegesQuerySchema>;
export type CreateCollegeAdditionRequestInput = z.infer<
  typeof createCollegeAdditionRequestSchema
>;
export type ReviewCollegeAdditionRequestInput = z.infer<
  typeof reviewCollegeAdditionRequestSchema
>;
export type UploadApprovedRosterInput = z.infer<typeof uploadApprovedRosterSchema>;
