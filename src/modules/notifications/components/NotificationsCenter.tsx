"use client";

import * as React from "react";
import Link from "next/link";
import { Bell, Check, CheckCheck, ExternalLink, Megaphone, RefreshCw } from "lucide-react";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import type { NotificationDTO } from "@/modules/notifications/types/notifications.types";

interface NotificationsCenterProps {
  initialNotifications: NotificationDTO[];
  initialUnreadCount?: number;
  canAnnounce: boolean;
  isPlatformAdmin?: boolean;
  availableColleges?: { id: string; name: string }[];
}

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

export function NotificationsCenter({
  initialNotifications,
  initialUnreadCount,
  canAnnounce,
  isPlatformAdmin = false,
  availableColleges = [],
}: NotificationsCenterProps) {
  const [notifications, setNotifications] = React.useState(initialNotifications);
  const [totalUnreadCount, setTotalUnreadCount] = React.useState(
    initialUnreadCount ?? initialNotifications.filter((n) => !n.isRead).length
  );
  const [unreadOnly, setUnreadOnly] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [targetCollegeId, setTargetCollegeId] = React.useState("");
  const [broadcasting, setBroadcasting] = React.useState(false);
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [markingAll, setMarkingAll] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);

  const unreadCount = totalUnreadCount;

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/notifications/me?includeMeta=true&limit=50${unreadOnly ? "&unreadOnly=true" : ""}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        setError("Failed to refresh notifications.");
        return;
      }
      const payload = (await res.json()) as {
        success?: boolean;
        data?: { items: NotificationDTO[]; unreadCount: number };
      };
      if (payload.success && payload.data) {
        setNotifications(payload.data.items);
        setTotalUnreadCount(payload.data.unreadCount);
      }
    } catch {
      setError("Unable to refresh notifications right now.");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleMarkOneRead(id: string) {
    if (busyId) return;
    setError(null);
    setBusyId(id);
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
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
      setTotalUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      setError("Unable to update notification right now.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    if (markingAll || unreadCount === 0) return;
    setError(null);
    setMarkingAll(true);
    try {
      const res = await fetch("/api/v1/notifications/read", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      if (!res.ok) {
        setError("Failed to mark notifications as read.");
        return;
      }
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setTotalUnreadCount(0);
      setStatusMsg("All notifications marked as read.");
    } catch {
      setError("Unable to update notifications right now.");
    } finally {
      setMarkingAll(false);
    }
  }

  async function handleBroadcast(e: React.FormEvent) {
    e.preventDefault();
    if (broadcasting) return;
    setError(null);
    setStatusMsg(null);
    const audienceLabel = targetCollegeId
      ? availableColleges.find((c) => c.id === targetCollegeId)?.name ?? "selected college"
      : isPlatformAdmin
        ? "ALL active platform users"
        : "your college students";
    if (!window.confirm(`Send this announcement to ${audienceLabel}?`)) return;

    setBroadcasting(true);
    try {
      const res = await fetch("/api/v1/admin/notifications/announce", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          message: message.trim(),
          ...(isPlatformAdmin && targetCollegeId ? { targetCollegeId } : {}),
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { recipientCount: number };
        error?: { message?: string };
      } | null;
      if (!res.ok || !payload?.success) {
        setError(payload?.error?.message ?? "Announcement failed.");
        return;
      }
      setTitle("");
      setMessage("");
      setTargetCollegeId("");
      setStatusMsg(`Announcement queued for ${payload.data?.recipientCount ?? 0} users.`);
    } catch {
      setError("Unable to send announcement right now.");
    } finally {
      setBroadcasting(false);
    }
  }

  const displayed = unreadOnly
    ? notifications.filter((n) => !n.isRead)
    : notifications;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900">Notifications Center</h1>
            <Badge
              variant={unreadCount > 0 ? "warning" : "secondary"}
              data-testid="unread-count-badge"
            >
              {unreadCount} unread
            </Badge>
          </div>
          <p className="text-sm text-slate-600">
            Updates on verifications, enrollments, assessments, and career drives.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
            data-testid="refresh-notifications"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setUnreadOnly((v) => !v)}
            data-testid="toggle-unread-only"
          >
            {unreadOnly ? "Show All" : "Unread Only"}
          </Button>
          <Button
            size="sm"
            disabled={markingAll || unreadCount === 0}
            onClick={() => void handleMarkAllRead()}
            data-testid="mark-all-read-button"
          >
            <CheckCheck className="h-4 w-4" />
            {markingAll ? "Updating…" : "Mark All Read"}
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {statusMsg && (
        <Alert variant="success">
          <AlertDescription>{statusMsg}</AlertDescription>
        </Alert>
      )}

      {canAnnounce && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Megaphone className="h-4 w-4" />
              Broadcast Announcement
            </CardTitle>
          </CardHeader>
          <form onSubmit={handleBroadcast}>
            <CardContent className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="announce-title">Title</Label>
                <Input
                  id="announce-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="announce-message">Message</Label>
                <Input
                  id="announce-message"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  required
                />
              </div>
              {isPlatformAdmin && (
                <div className="space-y-1">
                  <Label htmlFor="announce-target-college">Target Audience</Label>
                  <select
                    id="announce-target-college"
                    value={targetCollegeId}
                    onChange={(e) => setTargetCollegeId(e.target.value)}
                    data-testid="announce-target-college-select"
                    className="h-10 w-full rounded-lg border border-[#E7E5E4] bg-white px-3 text-sm text-[#1C1917]"
                  >
                    <option value="">All Active Platform Users (Global Broadcast)</option>
                    {availableColleges.map((c) => (
                      <option key={c.id} value={c.id}>
                        College: {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <Button type="submit" size="sm" disabled={broadcasting}>
                {broadcasting ? "Sending…" : "Send Announcement"}
              </Button>
            </CardContent>
          </form>
        </Card>
      )}

      <div className="space-y-3">
        {displayed.length === 0 ? (
          <Card>
            <CardContent
              className="py-12 text-center text-sm text-slate-500"
              data-testid="empty-notifications"
            >
              No notifications to display.
            </CardContent>
          </Card>
        ) : (
          displayed.map((n) => (
            <Card key={n.id} data-testid={`notification-card-${n.id}`}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <CardTitle className="flex items-center gap-2 text-base break-words">
                      <Bell className="h-4 w-4 shrink-0 text-slate-600" />
                      {n.title}
                    </CardTitle>
                    <CardDescription className="break-words">{n.message}</CardDescription>
                    <p className="text-[11px] text-slate-500">
                      {formatRelativeTime(n.createdAt)}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{n.type}</Badge>
                    {!n.isRead && <Badge variant="warning">Unread</Badge>}
                    {!n.isRead && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyId === n.id}
                        onClick={() => void handleMarkOneRead(n.id)}
                        data-testid={`mark-read-${n.id}`}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Mark Read
                      </Button>
                    )}
                    {n.actionUrl && (
                      <Link href={n.actionUrl}>
                        <Button type="button" size="sm" variant="ghost">
                          <ExternalLink className="h-3.5 w-3.5" />
                          View
                        </Button>
                      </Link>
                    )}
                  </div>
                </div>
              </CardHeader>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
