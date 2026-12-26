import { redirect } from "next/navigation";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { listPosts } from "@/modules/community/services/community.service";
import { CommunityBoard } from "@/modules/community/components/CommunityBoard";
import { listPublishedCourses } from "@/modules/courses/services/courses.service";

export default async function DashboardCommunityPage() {
  let ctx;
  try {
    ctx = await requireAuth();
  } catch {
    redirect("/login");
  }

  const [posts, courseRes] = await Promise.all([
    listPosts(ctx, {}),
    listPublishedCourses({ page: 1, limit: 50 }).catch(() => ({ items: [], total: 0 })),
  ]);

  const isPlatformAdmin =
    ctx.activeRoles.includes("platform_admin") ||
    ctx.activeRoles.includes("super_admin");
  const isModerator = isPlatformAdmin;
  const availableCourses = courseRes.items.map((c) => ({
    id: c.id,
    title: c.title,
  }));

  return (
    <CommunityBoard
      initialPosts={posts}
      isModerator={isModerator}
      canPostGlobalAnnouncement={isPlatformAdmin}
      availableCourses={availableCourses}
    />
  );
}
