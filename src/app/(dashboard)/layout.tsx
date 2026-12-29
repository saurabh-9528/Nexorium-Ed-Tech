import type { ReactNode } from "react";
import Link from "next/link";
import { GraduationCap } from "lucide-react";
import { NotificationBell } from "@/modules/notifications/components/NotificationBell";
import { DashboardMobileNav } from "@/shared/components/DashboardMobileNav";

const WORKSPACE_LINKS = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/courses", label: "Learning" },
  { href: "/dashboard/projects", label: "Projects" },
  { href: "/dashboard/community", label: "Community" },
  { href: "/dashboard/internships", label: "Careers" },
  { href: "/dashboard/settings", label: "Settings" },
] as const;

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#FAFAF9] text-[#1C1917]">
      <header className="sticky top-0 z-40 border-b border-[#E7E5E4] bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <Link
              href="/dashboard"
              className="flex items-center gap-2 truncate text-sm font-bold tracking-tight text-[#1C1917]"
            >
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#047857] text-white">
                <GraduationCap className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="hidden sm:inline">Nexorium</span>
            </Link>
            <nav aria-label="Workspace" className="hidden items-center gap-4 text-xs font-medium text-[#57534E] md:flex">
              {WORKSPACE_LINKS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="transition-colors hover:text-[#047857]"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-2.5">
            <Link
              href="/dashboard/notifications"
              className="hidden text-xs font-medium text-[#57534E] transition-colors hover:text-[#047857] sm:inline"
            >
              Notifications
            </Link>
            <NotificationBell />
            <DashboardMobileNav />
          </div>
        </div>
      </header>
      <main id="main-content">{children}</main>
    </div>
  );
}
