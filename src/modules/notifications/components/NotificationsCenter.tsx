"use client";

import * as React from "react";
import { Bell, CheckCheck, Megaphone } from "lucide-react";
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
  canAnnounce: boolean;
}

export function NotificationsCenter({
  initialNotifications,
  canAnnounce,
}: NotificationsCenterProps) {
  const [notifications, setNotifications] = React.useState(initialNotifications);
  const [unreadOnly, setUnreadOnly] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [message, setMessage] = React.useState("");
  const [statusMsg, setStatusMsg] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handleMarkAllRead() {
    setError(null);
    const res = await fetch("/api/v1/notifications/read", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    });
    if (res.ok) {
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setStatusMsg("All notifications marked as read.");
    }
  }

  async function handleBroadcast(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    const res = await fetch("/api/v1/admin/notifications/announce", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, message }),
    });
    const payload = (await res.json()) as {
      success: boolean;
      data?: { recipientCount: number };
      error?: { message: string };
    };
    if (!res.ok || !payload.success) {
      setError(payload.error?.message ?? "Announcement failed.");
      return;
    }
    setTitle("");
    setMessage("");
    setStatusMsg(`Announcement sent to ${payload.data?.recipientCount ?? 0} users.`);
  }

  const displayed = unreadOnly
    ? notifications.filter((n) => !n.isRead)
    : notifications;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Notifications Center</h1>
          <p className="text-sm text-slate-600">
            Updates on verifications, enrollments, assessments, and career drives.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setUnreadOnly((v) => !v)}
          >
            {unreadOnly ? "Show All" : "Unread Only"}
          </Button>
          <Button size="sm" onClick={handleMarkAllRead}>
            <CheckCheck className="h-4 w-4" />
            Mark All Read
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
                <Label>Title</Label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <Label>Message</Label>
                <Input
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  required
                />
              </div>
              <Button type="submit" size="sm">
                Send Announcement
              </Button>
            </CardContent>
          </form>
        </Card>
      )}

      <div className="space-y-3">
        {displayed.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-slate-500">
              No notifications to display.
            </CardContent>
          </Card>
        ) : (
          displayed.map((n) => (
            <Card key={n.id}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Bell className="h-4 w-4 text-slate-600" />
                    {n.title}
                  </CardTitle>
                  <div className="flex gap-2">
                    <Badge variant="secondary">{n.type}</Badge>
                    {!n.isRead && <Badge variant="warning">Unread</Badge>}
                  </div>
                </div>
                <CardDescription>{n.message}</CardDescription>
              </CardHeader>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
