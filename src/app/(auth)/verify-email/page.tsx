import { VerifyEmailCard } from "@/modules/auth/components/VerifyEmailCard";

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string }>;
}) {
  const { email } = await searchParams;
  return <VerifyEmailCard initialEmail={email ?? ""} />;
}
