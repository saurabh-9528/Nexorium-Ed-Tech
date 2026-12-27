import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { ResetPasswordForm } from "@/modules/auth/components/ResetPasswordForm";

export const metadata = buildPageMetadata({
  title: "Reset Password",
  description: "Choose a new password for your Nexorium Ed Tech account.",
  path: "/reset-password",
  noIndex: true,
});

export default function ResetPasswordPage() {
  return <ResetPasswordForm />;
}
