"use client";

import * as React from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";

const NAV_LINKS = [
  { href: "/courses", label: "Courses" },
  { href: "/colleges", label: "Colleges" },
  { href: "/careers", label: "Internships & Careers" },
] as const;

export function PublicMobileNav() {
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
        aria-label={open ? "Close navigation menu" : "Open navigation menu"}
        aria-expanded={open}
        aria-controls="public-mobile-nav-panel"
        onClick={() => setOpen((prev) => !prev)}
        data-testid="mobile-nav-toggle"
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
          id="public-mobile-nav-panel"
          aria-label="Mobile navigation"
          data-testid="mobile-nav-panel"
          className="absolute left-0 right-0 top-16 z-50 border-b border-slate-200 bg-white px-4 py-4 shadow-md"
        >
          <ul className="flex flex-col gap-2 text-sm">
            {NAV_LINKS.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className="block rounded-md px-3 py-2 font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                >
                  {item.label}
                </Link>
              </li>
            ))}
            <li className="mt-2 flex flex-col gap-2 border-t border-slate-100 pt-3">
              <Link
                href="/login"
                onClick={() => setOpen(false)}
                className="inline-flex h-9 items-center justify-center rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 hover:bg-slate-50"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                onClick={() => setOpen(false)}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-[#047857] px-3 text-sm font-semibold text-white hover:bg-[#065F46]"
              >
                Get Started
              </Link>
            </li>
          </ul>
        </nav>
      )}
    </div>
  );
}
