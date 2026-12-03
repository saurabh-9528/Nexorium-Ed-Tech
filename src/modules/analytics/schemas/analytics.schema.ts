import { z } from "zod";

export const analyticsQuerySchema = z
  .object({
    collegeId: z.string().uuid().optional(),
  })
  .strict();

export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
