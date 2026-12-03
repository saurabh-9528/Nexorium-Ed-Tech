import { redirect } from "next/navigation";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { listPosts } from "@/modules/community/services/community.service";
import { CommunityBoard } from "@/modules/community/components/CommunityBoard";

export default async function DashboardCommunityPage() {
  let ctx;
  try {
    ctx = await requireAuth();
  } catch {
    redirect("/login");
  }

  const posts = await listPosts(ctx, {});
  const isModerator =
    ctx.activeRoles.includes("platform_admin") ||
    ctx.activeRoles.includes("super_admin") ||
    ctx.activeRoles.includes("instructor");

  return <CommunityBoard initialPosts={posts} isModerator={isModerator} />;
}
