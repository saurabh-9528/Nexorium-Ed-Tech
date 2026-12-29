import { redirect } from "next/navigation";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { AccountSettingsView } from "@/modules/account-lifecycle/components/AccountSettingsView";

export const dynamic = "force-dynamic";

export const metadata = buildPageMetadata({
  title: "Account Settings",
  description: "Manage your Nexorium Ed Tech profile, security settings, and account lifecycle.",
  path: "/dashboard/settings",
  noIndex: true,
});

export default async function AccountSettingsPage() {
  let actor;
  try {
    actor = await requireAuth();
  } catch {
    redirect("/login?next=/dashboard/settings");
  }

  return (
    <AccountSettingsView
      profile={{
        fullName: actor.profile.fullName,
        email: actor.email,
        mobile: actor.profile.mobile,
        accountStatus: actor.profile.accountStatus,
        isActive: actor.profile.isActive,
        roles: actor.activeRoles,
      }}
    />
  );
}
