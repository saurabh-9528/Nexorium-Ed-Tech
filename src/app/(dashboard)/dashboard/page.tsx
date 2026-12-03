import { redirect } from "next/navigation";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { DashboardShell } from "@/modules/users/components/DashboardShell";

export default async function DashboardPage() {
  let context;
  try {
    context = await requireAuth();
  } catch {
    redirect("/login");
  }

  let hasVerifiedStudentProfile = false;
  if (context.activeRoles.includes("student")) {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("student_profiles")
      .select("verification_status")
      .eq("user_id", context.userId)
      .maybeSingle();

    hasVerifiedStudentProfile = data?.verification_status === "verified";
  }

  return (
    <DashboardShell
      context={context}
      hasVerifiedStudentProfile={hasVerifiedStudentProfile}
    />
  );
}
