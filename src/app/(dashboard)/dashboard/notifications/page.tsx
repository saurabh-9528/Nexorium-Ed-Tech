import { redirect } from "next/navigation";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { listMyNotifications } from "@/modules/notifications/services/notifications.service";
import { NotificationsCenter } from "@/modules/notifications/components/NotificationsCenter";

export default async function DashboardNotificationsPage() {
  let ctx;
  try {
    ctx = await requireAuth();
  } catch {
    redirect("/login");
  }

  const notifications = await listMyNotifications(ctx.userId, false);
  const canAnnounce =
    ctx.activeRoles.includes("platform_admin") ||
    ctx.activeRoles.includes("super_admin") ||
    (ctx.activeRoles.includes("college_admin") && Boolean(ctx.partnerCollegeId));

  return (
    <NotificationsCenter
      initialNotifications={notifications}
      canAnnounce={canAnnounce}
    />
  );
}
