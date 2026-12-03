import { redirect } from "next/navigation";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { getMyStudentProfile } from "@/modules/students/services/students.service";
import { StudentOnboardingWizard } from "@/modules/students/components/StudentOnboardingWizard";

export default async function StudentOnboardingPage() {
  let ctx;
  try {
    ctx = await requireRole(["student"]);
  } catch {
    redirect("/dashboard");
  }

  const profile = await getMyStudentProfile(ctx.userId);
  return <StudentOnboardingWizard initialProfile={profile} />;
}
