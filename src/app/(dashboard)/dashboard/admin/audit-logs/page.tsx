import { redirect } from "next/navigation";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { listAuditLogs } from "@/modules/admin/services/admin.service";
import { AuditLogsView } from "@/modules/admin/components/AuditLogsView";

export default async function AdminAuditLogsPage() {
  let actor;
  try {
    actor = await requireRole(["super_admin", "platform_admin"]);
  } catch {
    redirect("/dashboard");
  }

  const { items, total } = await listAuditLogs(actor, { page: 1, limit: 25 });
  return <AuditLogsView logs={items} total={total} />;
}
