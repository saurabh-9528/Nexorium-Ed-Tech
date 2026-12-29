import { redirect } from "next/navigation";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { listEligibleDeletionRequests } from "@/modules/account-lifecycle/services/account-anonymization.service";
import { AdminAccountDeletionsView } from "@/modules/account-lifecycle/components/AdminAccountDeletionsView";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Account Deletion Requests",
  description: "Review and process account deletion and anonymization requests.",
  path: "/dashboard/admin/account-deletions",
  noIndex: true,
});

export default async function AdminAccountDeletionsPage() {
  let actor;
  try {
    actor = await requireRole(["super_admin", "platform_admin"]);
  } catch {
    redirect("/dashboard");
  }

  let res;
  try {
    res = await listEligibleDeletionRequests(actor, 1, 20);
  } catch (err) {
    console.error("[ADMIN_DELETIONS_PAGE_LOAD_FAILED]", err);
    return (
      <div className="mx-auto max-w-2xl px-6 py-16 text-center">
        <h1 className="text-xl font-bold text-[#1C1917]">Account Deletion Requests</h1>
        <p className="mt-2 text-sm text-[#991B1B]">
          Unable to load deletion requests right now. Please try again shortly.
        </p>
      </div>
    );
  }

  return (
    <AdminAccountDeletionsView
      initialItems={res.items}
      initialTotal={res.total}
      initialSummary={
        res.summary ?? {
          total: res.total,
          pendingRecovery: 0,
          eligibleForApproval: 0,
          processing: 0,
          completed: 0,
          rejected: 0,
          failed: 0,
        }
      }
    />
  );
}
