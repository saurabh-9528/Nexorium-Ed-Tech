import { redirect } from "next/navigation";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { listProjects } from "@/modules/projects/services/projects.service";
import { ProjectsWorkspace } from "@/modules/projects/components/ProjectsWorkspace";

export default async function DashboardProjectsPage() {
  let ctx;
  try {
    ctx = await requireAuth();
  } catch {
    redirect("/login");
  }

  const projects = await listProjects();
  const isMentorOrAdmin =
    ctx.activeRoles.includes("mentor") ||
    ctx.activeRoles.includes("instructor") ||
    ctx.activeRoles.includes("platform_admin") ||
    ctx.activeRoles.includes("super_admin");

  return (
    <ProjectsWorkspace
      initialProjects={projects}
      currentUserId={ctx.userId}
      isMentorOrAdmin={isMentorOrAdmin}
    />
  );
}
