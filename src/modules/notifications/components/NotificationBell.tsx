"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, Check, CheckCheck, ExternalLink, RefreshCw } from "lucide-react";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import type { NotificationDTO } from "@/modules/notifications/types/notifications.types";

const POLL_INTERVAL_MS = 60_000;

function formatRelativeTime(iso: string): string {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function NotificationBell() {
  const [open, setOpen] = React.useState(false);
  const [items, setItems] = React.useState<NotificationDTO[]>([]);
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [markingAll, setMarkingAll] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const inflightRef = React.useRef(false);

  const loadRecent = React.useCallback(async (showSpinner = false) => {
    if (inflightRef.current) return;
    inflightRef.current = true;
    if (showSpinner) setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/notifications/me?includeMeta=true&limit=5", {
        cache: "no-store",
      });
      if (res.status === 401) {
        // Silently skip when unauthenticated (e.g. session expired).
        return;
      }
      if (!res.ok) {
        setError("Unable to load notifications.");
        return;
      }
      const payload = (await res.json()) as {
        success?: boolean;
        data?: { items: NotificationDTO[]; unreadCount: number };
      };
      if (payload.success && payload.data) {
        setItems(payload.data.items);
        setUnreadCount(payload.data.unreadCount);
      }
    } catch {
      setError("Network error loading notifications.");
    } finally {
      inflightRef.current = false;
      if (showSpinner) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/notifications/me?includeMeta=true&limit=5", { cache: "no-store" })
      .then(async (res) => {
        if (cancelled || res.status === 401) return;
        if (!res.ok) {
          setError("Unable to load notifications.");
          return;
        }
        const payload = (await res.json()) as {
          success?: boolean;
          data?: { items: NotificationDTO[]; unreadCount: number };
        };
        if (!cancelled && payload.success && payload.data) {
          setError(null);
          setItems(payload.data.items);
          setUnreadCount(payload.data.unreadCount);
        }
      })
      .catch(() => {
        if (!cancelled) setError("Network error loading notifications.");
      });

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadRecent(false);
      }
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [loadRecent]);

  React.useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  async function handleToggle() {
    const next = !open;
    setOpen(next);
    if (next) {
      await loadRecent(true);
    }
  }

  async function handleMarkRead(id: string) {
    if (busyId) return;
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch("/api/v1/notifications/read", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationIds: [id] }),
      });
      if (!res.ok) {
        setError("Failed to mark notification as read.");
        return;
      }
      setItems((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      setError("Unable to update notification.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    if (markingAll || unreadCount === 0) return;
    setMarkingAll(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/notifications/read", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      if (!res.ok) {
        setError("Failed to mark all as read.");
        return;
      }
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      setError("Unable to update notifications.");
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => void handleToggle()}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ""}`}
        aria-expanded={open}
        aria-haspopup="menu"
        data-testid="header-notification-bell"
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-400"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            data-testid="header-notification-badge"
            className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-none text-white"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Recent notifications"
          data-testid="notification-dropdown"
          className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-slate-900">Notifications</span>
              {unreadCount > 0 && (
                <Badge variant="warning" className="text-[10px]">
                  {unreadCount}
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void loadRecent(true)}
                aria-label="Refresh notifications"
                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              </button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={markingAll || unreadCount === 0}
                onClick={() => void handleMarkAllRead()}
                className="h-7 px-2 text-xs"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                All read
              </Button>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto">
            {error ? (
              <div className="space-y-2 p-4 text-center text-xs text-rose-700">
                <p>{error}</p>
                <Button size="sm" variant="outline" onClick={() => void loadRecent(true)}>
                  Retry
                </Button>
              </div>
            ) : loading && items.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-500">Loading…</p>
            ) : items.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                You are all caught up.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {items.map((n) => (
                  <li
                    key={n.id}
                    className={`p-3 text-xs ${n.isRead ? "bg-white" : "bg-amber-50/40"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate font-semibold text-slate-900">{n.title}</p>
                        <p className="line-clamp-2 text-slate-600">{n.message}</p>
                        <p className="text-[10px] text-slate-400">
                          {formatRelativeTime(n.createdAt)}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {!n.isRead && (
                          <button
                            type="button"
                            disabled={busyId === n.id}
                            onClick={() => void handleMarkRead(n.id)}
                            aria-label="Mark as read"
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {n.actionUrl && (
                          <Link
                            href={n.actionUrl}
                            onClick={() => setOpen(false)}
                            aria-label="Open notification link"
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-slate-100 px-3 py-2 text-center">
            <Link
              href="/dashboard/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-medium text-slate-900 hover:underline"
              data-testid="view-all-notifications-link"
            >
              View all notifications
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
