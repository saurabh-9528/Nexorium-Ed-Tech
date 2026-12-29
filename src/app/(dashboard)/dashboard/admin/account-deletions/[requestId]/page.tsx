import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { getDeletionRequestDetail } from "@/modules/account-lifecycle/services/account-anonymization.service";
import { AdminDeletionDetailView } from "@/modules/account-lifecycle/components/AdminDeletionDetailView";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Deletion Request Details",
  description: "Review, approve, reject, or retry an account deletion request.",
  path: "/dashboard/admin/account-deletions",
  noIndex: true,
});

const idSchema = z.string().uuid();

async function loadDeletionDetail(
  actor: Awaited<ReturnType<typeof requireRole>>,
  requestId: string
) {
  const req = await getDeletionRequestDetail(actor, requestId);
  return { req, serverNowMs: Date.now() };
}

export default async function AdminDeletionDetailPage({
  params,
}: {
  params: Promise<{ requestId: string }>;
}) {
  let actor;
  try {
    actor = await requireRole(["super_admin", "platform_admin"]);
  } catch {
    redirect("/dashboard");
  }

  const { requestId } = await params;
  if (!idSchema.safeParse(requestId).success) {
    notFound();
  }

  let data;
  try {
    data = await loadDeletionDetail(actor, requestId);
  } catch {
    notFound();
  }

  return (
    <AdminDeletionDetailView
      initialRequest={data.req}
      currentAdminId={actor.userId}
      serverNowMs={data.serverNowMs}
    />
  );
}
