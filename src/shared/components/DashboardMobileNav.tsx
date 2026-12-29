"use client";

import * as React from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";

const DASHBOARD_MOBILE_LINKS = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/courses", label: "Learning" },
  { href: "/dashboard/projects", label: "Projects" },
  { href: "/dashboard/community", label: "Community" },
  { href: "/dashboard/internships", label: "Careers" },
  { href: "/dashboard/notifications", label: "Notifications" },
  { href: "/dashboard/settings", label: "Settings" },
] as const;

/**
 * Accessible mobile navigation drawer for authenticated workspace pages (QA-BUG-014).
 * Ensures mobile users (<768px) can navigate between primary dashboard routes.
 */
export function DashboardMobileNav() {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <div className="md:hidden">
      <button
        type="button"
        aria-label={open ? "Close workspace menu" : "Open workspace menu"}
        aria-expanded={open}
        aria-controls="dashboard-mobile-nav-panel"
        onClick={() => setOpen((prev) => !prev)}
        data-testid="dashboard-mobile-nav-toggle"
        className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#ECFDF5] focus:outline-none focus:ring-2 focus:ring-[#047857]"
      >
        {open ? (
          <X className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Menu className="h-4 w-4" aria-hidden="true" />
        )}
      </button>

      {open && (
        <nav
          id="dashboard-mobile-nav-panel"
          aria-label="Mobile workspace navigation"
          data-testid="dashboard-mobile-nav-panel"
          className="absolute left-0 right-0 top-14 z-50 border-b border-[#E7E5E4] bg-white px-4 py-3 shadow-md"
        >
          <ul className="flex flex-col gap-1 text-sm">
            {DASHBOARD_MOBILE_LINKS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="block rounded-lg px-3 py-2 font-medium text-[#57534E] hover:bg-[#ECFDF5] hover:text-[#047857]"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}
