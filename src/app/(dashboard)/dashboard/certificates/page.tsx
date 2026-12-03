import { redirect } from "next/navigation";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { getMyCertificates } from "@/modules/certificates/services/certificates.service";
import { StudentCertificatesView } from "@/modules/certificates/components/StudentCertificatesView";

export default async function DashboardCertificatesPage() {
  let ctx;
  try {
    ctx = await requireAuth();
  } catch {
    redirect("/login");
  }

  const certificates = await getMyCertificates(ctx.userId);
  return <StudentCertificatesView certificates={certificates} />;
}
