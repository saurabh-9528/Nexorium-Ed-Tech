import { z } from "zod";

export const markNotificationsReadSchema = z
  .object({
    notificationIds: z.array(z.string().uuid()).min(1).max(100).optional(),
    all: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.all === true || (v.notificationIds && v.notificationIds.length > 0), {
    message: "Specify all: true or provide notificationIds.",
  });

export const broadcastAnnouncementSchema = z
  .object({
    title: z.string().trim().min(3).max(150),
    message: z.string().trim().min(5).max(2000),
    actionUrl: z
      .string()
      .trim()
      .refine((u) => u.startsWith("/"), {
        message: "actionUrl must be a safe relative path starting with /.",
      })
      .nullable()
      .optional(),
    targetCollegeId: z.string().uuid().nullable().optional(),
  })
  .strict();

export type MarkNotificationsReadInput = z.infer<typeof markNotificationsReadSchema>;
export type BroadcastAnnouncementInput = z.infer<typeof broadcastAnnouncementSchema>;
