import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { RegisterForm } from "@/modules/auth/components/RegisterForm";

export const metadata = buildPageMetadata({
  title: "Create Account",
  description: "Register for a Nexorium Ed Tech student or learner account.",
  path: "/register",
  noIndex: true,
});

export default function RegisterPage() {
  return <RegisterForm />;
}
