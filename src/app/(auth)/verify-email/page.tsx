import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { VerifyEmailCard } from "@/modules/auth/components/VerifyEmailCard";

export const metadata = buildPageMetadata({
  title: "Verify Email",
  description: "Confirm your email address to activate your Nexorium Ed Tech account.",
  path: "/verify-email",
  noIndex: true,
});

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email } = await searchParams;
  return <VerifyEmailCard initialEmail={email ?? ""} />;
}
