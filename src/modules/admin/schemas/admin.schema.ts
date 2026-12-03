import { z } from "zod";

export const listAuditLogsQuerySchema = z
  .object({
    action: z.string().trim().max(120).optional(),
    resourceType: z.string().trim().max(120).optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
