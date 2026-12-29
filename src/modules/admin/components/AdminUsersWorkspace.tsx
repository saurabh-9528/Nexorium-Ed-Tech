"use client";

import * as React from "react";
import Link from "next/link";
import { ShieldCheck, Users } from "lucide-react";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import { Button, buttonVariants } from "@/shared/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import type { AppRole } from "@/modules/auth/types/auth.types";

export interface AdminUserSummary {
  id: string;
  fullName: string | null;
  email: string;
  accountStatus: string;
  isActive: boolean;
  roles: AppRole[];
}

const ASSIGNABLE_ROLES: AppRole[] = [
  "student",
  "instructor",
  "mentor",
  "partner",
  "college_admin",
  "platform_admin",
];

export function AdminUsersWorkspace({
  initialUsers,
  canAssignPlatformAdmin,
  canAssignRoles,
}: {
  initialUsers: AdminUserSummary[];
  canAssignPlatformAdmin: boolean;
  canAssignRoles?: boolean;
}) {
  const canManageRoles = canAssignRoles ?? canAssignPlatformAdmin;
  const [users, setUsers] = React.useState(initialUsers);
  const [query, setQuery] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [roleSelections, setRoleSelections] = React.useState<Record<string, AppRole>>({});
  const [collegeInputs, setCollegeInputs] = React.useState<Record<string, string>>({});
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const filtered = users.filter((u) => {
    const q = query.trim().toLowerCase();
    const matchesQ =
      !q ||
      u.email.toLowerCase().includes(q) ||
      (u.fullName ?? "").toLowerCase().includes(q);
    const matchesStatus =
      statusFilter === "all" || u.accountStatus === statusFilter;
    return matchesQ && matchesStatus;
  });

  async function handleAssignRole(user: AdminUserSummary) {
    if (busyId || !canManageRoles) return;
    const role = roleSelections[user.id] ?? "instructor";
    const collegeId = (collegeInputs[user.id] ?? "").trim();
    if (role === "college_admin" && !collegeId) {
      setError("A partner college UUID is required when assigning college_admin.");
      return;
    }
    const confirmed = window.confirm(
      `Assign role "${role}" to ${user.email}? This action is audited.`
    );
    if (!confirmed) return;

    setError(null);
    setMessage(null);
    setBusyId(user.id);
    try {
      const res = await fetch(`/api/v1/admin/users/${user.id}/roles`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role,
          ...(role === "college_admin" ? { collegeId } : {}),
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;
      if (!res.ok || !payload?.success) {
        setError(payload?.error?.message ?? "Role assignment failed.");
        return;
      }
      setUsers((prev) =>
        prev.map((item) =>
          item.id === user.id && !item.roles.includes(role)
            ? { ...item, roles: [...item.roles, role] }
            : item
        )
      );
      setMessage(`Assigned "${role}" to ${user.email}.`);
    } catch {
      setError("Network error while assigning role.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleStatus(user: AdminUserSummary) {
    if (busyId) return;
    const nextStatus = user.accountStatus === "suspended" ? "active" : "suspended";
    const actionLabel = nextStatus === "suspended" ? "suspend" : "reactivate";
    const confirmed = window.confirm(
      `Are you sure you want to ${actionLabel} ${user.email}? This action is audited.`
    );
    if (!confirmed) return;

    setError(null);
    setMessage(null);
    setBusyId(user.id);
    try {
      const res = await fetch(`/api/v1/admin/users/${user.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          reason: `Admin portal ${actionLabel} action`,
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: { message?: string };
      } | null;
      if (!res.ok || !payload?.success) {
        setError(payload?.error?.message ?? "Account status update failed.");
        return;
      }
      setUsers((prev) =>
        prev.map((item) =>
          item.id === user.id
            ? { ...item, accountStatus: nextStatus, isActive: nextStatus === "active" }
            : item
        )
      );
      setMessage(`Updated ${user.email} status to "${nextStatus}".`);
    } catch {
      setError("Network error while updating account status.");
    } finally {
      setBusyId(null);
    }
  }

  const roleOptions = canAssignPlatformAdmin
    ? ASSIGNABLE_ROLES
    : ASSIGNABLE_ROLES.filter((r) => r !== "platform_admin");

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Users className="h-6 w-6" />
            User &amp; Role Administration
          </h1>
          <p className="text-sm text-slate-600">
            Manage user roles and account status. All sensitive changes are confirmed and recorded in audit logs.
          </p>
        </div>
        <Link
          href="/dashboard/admin/account-deletions"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Deletion requests
        </Link>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {message && (
        <Alert variant="success">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}

      <div className="flex flex-wrap gap-3">
        <Input
          className="max-w-sm"
          aria-label="Search users"
          placeholder="Search by name or email..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Filter by account status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 rounded-md border border-slate-200 bg-white px-3 text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="pending">Pending</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      <div className="space-y-3">
        {filtered.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-center text-sm text-slate-500">
              No users matched your filter.
            </CardContent>
          </Card>
        ) : (
          filtered.map((user) => {
            const isProtectedSuperAdmin = user.roles.includes("super_admin");
            const selectedRole = roleSelections[user.id] ?? "instructor";
            return (
              <Card key={user.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-base">
                        {isProtectedSuperAdmin && (
                          <ShieldCheck className="h-4 w-4 text-emerald-600" />
                        )}
                        {user.fullName ?? user.email}
                      </CardTitle>
                      <CardDescription>{user.email}</CardDescription>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          user.accountStatus === "active"
                            ? "success"
                            : user.accountStatus === "suspended"
                              ? "destructive"
                              : "warning"
                        }
                      >
                        {user.accountStatus}
                      </Badge>
                      {user.roles.map((r) => (
                        <Badge key={r} variant="secondary">
                          {r}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </CardHeader>
                {!isProtectedSuperAdmin && (
                  <CardContent className="flex flex-wrap items-end gap-3 border-t pt-3">
                    {canManageRoles && (
                      <>
                        <div className="space-y-1">
                          <Label htmlFor={`role-${user.id}`} className="text-xs">
                            Assign Role
                          </Label>
                          <select
                            id={`role-${user.id}`}
                            value={selectedRole}
                            onChange={(e) =>
                              setRoleSelections((prev) => ({
                                ...prev,
                                [user.id]: e.target.value as AppRole,
                              }))
                            }
                            className="h-9 rounded-md border border-slate-200 bg-white px-2 text-xs"
                          >
                            {roleOptions.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </div>
                        {selectedRole === "college_admin" && (
                          <div className="space-y-1">
                            <Label htmlFor={`college-${user.id}`} className="text-xs">
                              Partner College ID
                            </Label>
                            <Input
                              id={`college-${user.id}`}
                              className="h-9 w-56 text-xs"
                              placeholder="College UUID"
                              value={collegeInputs[user.id] ?? ""}
                              onChange={(e) =>
                                setCollegeInputs((prev) => ({
                                  ...prev,
                                  [user.id]: e.target.value,
                                }))
                              }
                            />
                          </div>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === user.id}
                          onClick={() => void handleAssignRole(user)}
                        >
                          Assign Role
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant={
                        user.accountStatus === "suspended" ? "default" : "destructive"
                      }
                      disabled={busyId === user.id}
                      onClick={() => void handleToggleStatus(user)}
                    >
                      {user.accountStatus === "suspended" ? "Reactivate" : "Suspend"}
                    </Button>
                  </CardContent>
                )}
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
