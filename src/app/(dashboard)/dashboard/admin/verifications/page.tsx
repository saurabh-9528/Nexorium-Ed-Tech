import { redirect } from "next/navigation";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { listCollegeAdditionRequests } from "@/modules/colleges/services/colleges.service";
import { listVerificationQueue } from "@/modules/students/services/students.service";
import { AdminVerificationsWorkspace } from "@/modules/colleges/components/AdminVerificationsWorkspace";

export default async function AdminVerificationsPage() {
  let actor;
  try {
    actor = await requireRole(["college_admin", "platform_admin", "super_admin"]);
  } catch {
    redirect("/dashboard");
  }

  const canReviewColleges =
    actor.activeRoles.includes("platform_admin") ||
    actor.activeRoles.includes("super_admin");

  const [studentQueue, collegeRequests] = await Promise.all([
    listVerificationQueue(actor, "pending_review", 1, 20),
    canReviewColleges
      ? listCollegeAdditionRequests(actor, "pending", 1, 20)
      : Promise.resolve({ items: [], total: 0 }),
  ]);

  return (
    <AdminVerificationsWorkspace
      canReviewColleges={canReviewColleges}
      initialStudentQueue={studentQueue.items}
      initialCollegeRequests={collegeRequests.items}
    />
  );
}
