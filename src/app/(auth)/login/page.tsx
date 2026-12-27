import { Suspense } from "react";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { LoginForm } from "@/modules/auth/components/LoginForm";

export const metadata = buildPageMetadata({
  title: "Sign In",
  description: "Sign in to your Nexorium Ed Tech account.",
  path: "/login",
  noIndex: true,
});

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="w-full max-w-md rounded-xl border border-[#E7E5E4] bg-white p-6 text-sm text-[#57534E]">Loading sign-in form...</div>}>
      <LoginForm />
    </Suspense>
  );
}
