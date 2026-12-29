"use client";

import * as React from "react";
import Link from "next/link";
import { RefreshCw, Search, ShieldAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import { Button, buttonVariants } from "@/shared/components/ui/button";
import { Card, CardContent } from "@/shared/components/ui/card";
import { Input } from "@/shared/components/ui/input";
import type {
  AccountDeletionRequestDTO,
  DeletionRequestStatus,
} from "@/modules/account-lifecycle/types/account-lifecycle.types";
import type { DeletionListSummary } from "@/modules/account-lifecycle/repositories/account-anonymization.repository";

const STATUS_OPTIONS = [
  { value: "all", label: "All requests" },
  { value: "pending_recovery", label: "Pending recovery" },
  { value: "eligible", label: "Eligible for approval" },
  { value: "processing", label: "Processing" },
  { value: "failed", label: "Failed processing" },
  { value: "completed", label: "Completed" },
  { value: "rejected", label: "Rejected" },
] as const;

function statusBadgeVariant(status: DeletionRequestStatus) {
  switch (status) {
    case "approved_deleted":
      return "success" as const;
    case "rejected":
      return "destructive" as const;
    case "awaiting_admin_review":
      return "warning" as const;
    default:
      return "outline" as const;
  }
}

function processingBadgeVariant(proc: string | undefined) {
  switch (proc) {
    case "completed":
      return "success" as const;
    case "failed":
      return "destructive" as const;
    case "processing":
      return "warning" as const;
    default:
      return "outline" as const;
  }
}

function formatUtc(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function AdminAccountDeletionsView({
  initialItems,
  initialTotal,
  initialSummary,
}: {
  initialItems: AccountDeletionRequestDTO[];
  initialTotal: number;
  initialSummary: DeletionListSummary;
}) {
  const [items, setItems] = React.useState(initialItems);
  const [total, setTotal] = React.useState(initialTotal);
  const [summary, setSummary] = React.useState(initialSummary);
  const [statusFilter, setStatusFilter] = React.useState("all");
  const [searchQuery, setSearchQuery] = React.useState("");
  const [appliedQuery, setAppliedQuery] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const limit = 20;

  const fetchList = React.useCallback(
    async (nextPage: number, nextStatus: string, nextQuery: string) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(nextPage),
          limit: String(limit),
        });
        if (nextStatus !== "all") params.set("status", nextStatus);
        if (nextQuery.trim()) params.set("q", nextQuery.trim());

        const res = await fetch(`/api/v1/admin/account-deletions?${params.toString()}`);
        const payload = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: {
            items: AccountDeletionRequestDTO[];
            total: number;
            summary?: DeletionListSummary;
          };
          error?: { message?: string };
        } | null;

        if (!res.ok || !payload?.success || !payload.data) {
          setError(payload?.error?.message ?? "Unable to load deletion requests.");
          return;
        }
        setItems(payload.data.items);
        setTotal(payload.data.total);
        if (payload.data.summary) setSummary(payload.data.summary);
      } catch {
        setError("Network error while loading deletion requests.");
      } finally {
        setLoading(false);
      }
    },
    []
  );

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setAppliedQuery(searchQuery);
    void fetchList(1, statusFilter, searchQuery);
  }

  function handleStatusChange(next: string) {
    setStatusFilter(next);
    setPage(1);
    void fetchList(1, next, appliedQuery);
  }

  const totalPages = Math.max(1, Math.ceil(total / limit));

  const kpis = [
    { label: "Total", value: summary.total, tone: "text-[#1C1917]" },
    { label: "Pending recovery", value: summary.pendingRecovery, tone: "text-[#57534E]" },
    { label: "Eligible", value: summary.eligibleForApproval, tone: "text-[#B45309]" },
    { label: "Processing", value: summary.processing, tone: "text-[#0369A1]" },
    { label: "Completed", value: summary.completed, tone: "text-[#047857]" },
    { label: "Rejected", value: summary.rejected, tone: "text-[#57534E]" },
    { label: "Failed", value: summary.failed, tone: "text-[#991B1B]" },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#047857]">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            Administration
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[#1C1917]">
            Account Deletion Requests
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Review 30-day recovery windows, approve eligible anonymization requests, reject with reason, and retry failed steps.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/dashboard/admin/users"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            User directory
          </Link>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading}
            onClick={() => void fetchList(page, statusFilter, appliedQuery)}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {kpis.map((k) => (
          <Card key={k.label} className="p-3">
            <p className="text-xs text-[#78716C]">{k.label}</p>
            <p className={`mt-1 text-xl font-bold tabular-nums ${k.tone}`}>{k.value}</p>
          </Card>
        ))}
      </div>

      {/* Controls */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
          <form onSubmit={handleSearchSubmit} className="flex flex-1 gap-2">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A8A29E]" aria-hidden="true" />
              <Input
                type="search"
                aria-label="Search by request or user UUID"
                placeholder="Search request ID or user ID..."
                className="pl-9"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <Button type="submit" variant="outline" size="sm" disabled={loading}>
              Search
            </Button>
          </form>
          <div className="flex items-center gap-2">
            <label htmlFor="deletion-status-filter" className="text-xs font-medium text-[#57534E]">
              Status
            </label>
            <select
              id="deletion-status-filter"
              value={statusFilter}
              onChange={(e) => handleStatusChange(e.target.value)}
              className="h-9 rounded-lg border border-[#E7E5E4] bg-white px-3 text-sm text-[#1C1917] focus:border-[#047857] focus:outline-none focus:ring-2 focus:ring-[#047857]/20"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {/* Results */}
      {loading && items.length === 0 ? (
        <Card className="p-6">
          <div className="space-y-3" aria-busy="true" aria-label="Loading deletion requests">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-12 animate-pulse rounded-lg bg-[#F5F5F4]" />
            ))}
          </div>
        </Card>
      ) : items.length === 0 ? (
        <Card className="p-10 text-center">
          <p className="text-sm font-medium text-[#1C1917]">No deletion requests found</p>
          <p className="mt-1 text-xs text-[#78716C]">
            Try changing the status filter or clearing your search query.
          </p>
        </Card>
      ) : (
        <>
          {/* Desktop table */}
          <Card className="hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E7E5E4] bg-[#FAFAF9] text-xs uppercase tracking-wide text-[#78716C]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Request</th>
                    <th className="px-4 py-3 font-medium">User ID</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Processing</th>
                    <th className="px-4 py-3 font-medium">Requested</th>
                    <th className="px-4 py-3 font-medium">Deadline (UTC)</th>
                    <th className="px-4 py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E5E4]">
                  {items.map((item) => (
                    <tr key={item.id} className="hover:bg-[#FAFAF9]">
                      <td className="px-4 py-3 font-mono text-xs text-[#1C1917]">
                        {item.id.slice(0, 8)}…
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#57534E]">
                        {item.userId.slice(0, 8)}…
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={statusBadgeVariant(item.status)}>
                          {item.status.replace(/_/g, " ")}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <Badge variant={processingBadgeVariant(item.processingStatus)}>
                            {item.processingStatus ?? "none"}
                          </Badge>
                          {item.status === "approved_deleted" &&
                            item.processingStatus === "completed" &&
                            !item.emailReleasedAt && (
                              <Badge variant="warning">email pending</Badge>
                            )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#57534E]">
                        {formatUtc(item.requestedAt)}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#57534E]">
                        {formatUtc(item.recoveryDeadline)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/dashboard/admin/account-deletions/${item.id}`}
                          className={buttonVariants({ variant: "outline", size: "sm" })}
                        >
                          Review
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Mobile cards */}
          <div className="space-y-3 md:hidden">
            {items.map((item) => (
              <Card key={item.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs font-semibold text-[#1C1917]">
                      {item.id.slice(0, 12)}…
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#78716C]">
                      User: {item.userId.slice(0, 12)}…
                    </p>
                  </div>
                  <Badge variant={statusBadgeVariant(item.status)}>
                    {item.status.replace(/_/g, " ")}
                  </Badge>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-[#57534E]">
                  <div>
                    <span className="text-[#78716C]">Requested:</span>{" "}
                    {formatUtc(item.requestedAt)}
                  </div>
                  <div>
                    <span className="text-[#78716C]">Deadline:</span>{" "}
                    {formatUtc(item.recoveryDeadline)}
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <Badge variant={processingBadgeVariant(item.processingStatus)}>
                    {item.processingStatus ?? "none"}
                  </Badge>
                  <Link
                    href={`/dashboard/admin/account-deletions/${item.id}`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    Review details
                  </Link>
                </div>
              </Card>
            ))}
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#57534E]">
            <span>
              Page {page} of {totalPages} ({total} total)
            </span>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page <= 1 || loading}
                onClick={() => {
                  const next = page - 1;
                  setPage(next);
                  void fetchList(next, statusFilter, appliedQuery);
                }}
              >
                Previous
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page >= totalPages || loading}
                onClick={() => {
                  const next = page + 1;
                  setPage(next);
                  void fetchList(next, statusFilter, appliedQuery);
                }}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
