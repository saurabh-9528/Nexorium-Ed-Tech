import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { ForgotPasswordForm } from "@/modules/auth/components/ForgotPasswordForm";

export const metadata = buildPageMetadata({
  title: "Forgot Password",
  description: "Request a password reset link for your Nexorium Ed Tech account.",
  path: "/forgot-password",
  noIndex: true,
});

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
