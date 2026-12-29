"use client";

import * as React from "react";
import { LogOut } from "lucide-react";
import { Button } from "@/shared/components/ui/button";

export function LogoutButton() {
  const [loading, setLoading] = React.useState(false);

  async function handleLogout() {
    setLoading(true);
    try {
      await fetch("/api/v1/auth/logout", { method: "POST" });
      // Hard navigation clears the Next.js Client Router Cache and in-memory
      // React state so pressing Back on a shared device never restores stale UI (DEF-016).
      window.location.replace("/login");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button variant="outline" size="sm" onClick={handleLogout} disabled={loading}>
      <LogOut className="h-4 w-4" />
      {loading ? "Signing out..." : "Sign out"}
    </Button>
  );
}
