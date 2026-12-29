import { redirect } from "next/navigation";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import {
  AdminUsersWorkspace,
  type AdminUserSummary,
} from "@/modules/admin/components/AdminUsersWorkspace";
import type { AppRole } from "@/modules/auth/types/auth.types";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage() {
  let actor;
  try {
    actor = await requireRole(["super_admin", "platform_admin"]);
  } catch {
    redirect("/dashboard");
  }

  let initialUsers: AdminUserSummary[] = [];
  try {
    const admin = getSupabaseAdminClient();
    const [{ data: profiles, error: profError }, { data: roles, error: roleError }] =
      await Promise.all([
        admin
          .from("profiles")
          .select("id, full_name, email, account_status, is_active")
          .order("created_at", { ascending: false })
          .limit(50),
        admin.from("user_roles").select("user_id, role"),
      ]);

    if (profError || roleError) {
      throw new Error((profError ?? roleError)?.message ?? "Failed to load users");
    }

    const roleMap = new Map<string, AppRole[]>();
    for (const r of roles ?? []) {
      const uid = r.user_id as string;
      const list = roleMap.get(uid) ?? [];
      list.push(r.role as AppRole);
      roleMap.set(uid, list);
    }

    initialUsers = (profiles ?? []).map((p) => ({
      id: p.id as string,
      fullName: (p.full_name as string | null) ?? null,
      email: p.email as string,
      accountStatus: String(p.account_status),
      isActive: Boolean(p.is_active),
      roles: roleMap.get(p.id as string) ?? [],
    }));
  } catch (err) {
    console.error("[ADMIN_USERS_PAGE_LOAD_FAILED]", err);
    return (
      <div className="mx-auto max-w-2xl px-6 py-16 text-center">
        <h1 className="text-xl font-bold text-[#1C1917]">User Administration</h1>
        <p className="mt-2 text-sm text-[#991B1B]">
          Unable to load user directory right now. Please try again shortly.
        </p>
      </div>
    );
  }

  const isSuperAdmin = actor.activeRoles.includes("super_admin");

  return (
    <AdminUsersWorkspace
      initialUsers={initialUsers}
      canAssignPlatformAdmin={isSuperAdmin}
      canAssignRoles={isSuperAdmin}
    />
  );
}
