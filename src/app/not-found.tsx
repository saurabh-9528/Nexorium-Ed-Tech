import type { Metadata } from "next";
import { NotFoundState } from "@/shared/components/states/NotFoundState";

export const metadata: Metadata = {
  title: "Page not found",
  description: "The requested page could not be found on Nexorium Ed Tech.",
  robots: { index: false, follow: false },
};

export default function RootNotFound() {
  return (
    <main id="main-content" className="min-h-screen bg-[#FAFAF9]">
      <NotFoundState />
    </main>
  );
}
