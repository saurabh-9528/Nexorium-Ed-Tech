import { redirect } from "next/navigation";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import {
  getUnreadNotificationCount,
  listMyNotifications,
} from "@/modules/notifications/services/notifications.service";
import { searchColleges } from "@/modules/colleges/services/colleges.service";
import { NotificationsCenter } from "@/modules/notifications/components/NotificationsCenter";

export default async function DashboardNotificationsPage() {
  let ctx;
  try {
    ctx = await requireAuth();
  } catch {
    redirect("/login");
  }

  const isPlatformAdmin =
    ctx.activeRoles.includes("platform_admin") ||
    ctx.activeRoles.includes("super_admin");
  const canAnnounce =
    isPlatformAdmin ||
    (ctx.activeRoles.includes("college_admin") && Boolean(ctx.partnerCollegeId));

  const [notifications, unreadCount, collegesRes] = await Promise.all([
    listMyNotifications(ctx.userId, false, { limit: 50, offset: 0 }),
    getUnreadNotificationCount(ctx.userId),
    isPlatformAdmin
      ? searchColleges({ page: 1, limit: 100 }).catch(() => ({ items: [], total: 0 }))
      : Promise.resolve({ items: [], total: 0 }),
  ]);

  const availableColleges = collegesRes.items.map((c) => ({
    id: c.id,
    name: c.name,
  }));

  return (
    <NotificationsCenter
      initialNotifications={notifications}
      initialUnreadCount={unreadCount}
      canAnnounce={canAnnounce}
      isPlatformAdmin={isPlatformAdmin}
      availableColleges={availableColleges}
    />
  );
}
