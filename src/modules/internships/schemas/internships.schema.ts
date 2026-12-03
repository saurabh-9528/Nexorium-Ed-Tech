import { z } from "zod";

export const createOpportunitySchema = z
  .object({
    organizationName: z.string().trim().min(2).max(200),
    title: z.string().trim().min(3).max(200),
    description: z.string().trim().min(10).max(5000),
    locationMode: z.enum(["remote", "onsite", "hybrid"]),
    location: z.string().trim().max(150).nullable().optional(),
    stipendOrCtcText: z.string().trim().min(1).max(100),
    targetCollegeId: z.string().uuid().nullable().optional(),
    allowedDegrees: z.array(z.string().trim().min(1).max(100)).default([]),
    minAcademicYear: z.coerce.number().int().min(1).max(6).default(1),
    applicationDeadline: z.string().datetime(),
    status: z.enum(["draft", "open"]).default("open"),
  })
  .strict();

export const applyOpportunitySchema = z
  .object({
    coverNote: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export const updateApplicationStatusSchema = z
  .object({
    status: z.enum([
      "shortlisted",
      "interviewing",
      "offered",
      "rejected",
    ]),
    partnerNotes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

export type CreateOpportunityInput = z.infer<typeof createOpportunitySchema>;
export type ApplyOpportunityInput = z.infer<typeof applyOpportunitySchema>;
export type UpdateApplicationStatusInput = z.infer<
  typeof updateApplicationStatusSchema
>;
