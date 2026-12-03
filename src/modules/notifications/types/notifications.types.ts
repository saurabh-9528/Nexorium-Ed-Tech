export type NotificationType =
  | "verification"
  | "enrollment"
  | "assessment"
  | "payment"
  | "certificate"
  | "career"
  | "community"
  | "system";

export interface NotificationDTO {
  id: string;
  recipientId: string;
  type: NotificationType;
  title: string;
  message: string;
  actionUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}
