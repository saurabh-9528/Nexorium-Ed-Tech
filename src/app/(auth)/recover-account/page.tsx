import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { RecoverAccountCard } from "@/modules/account-lifecycle/components/RecoverAccountCard";

export const metadata = buildPageMetadata({
  title: "Recover Account",
  description: "Restore a deactivated Nexorium Ed Tech account within the 30-day recovery window.",
  path: "/recover-account",
  noIndex: true,
});

export default async function RecoverAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = await searchParams;
  return <RecoverAccountCard token={token} />;
}
