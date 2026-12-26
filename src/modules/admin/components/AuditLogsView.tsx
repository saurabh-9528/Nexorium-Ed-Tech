"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, RefreshCw, RotateCcw, Search, Shield } from "lucide-react";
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
import type { AuditLogDTO } from "@/modules/admin/types/admin.types";

const PAGE_SIZE = 25;

export function AuditLogsView({
  logs: initialLogs,
  total: initialTotal,
}: {
  logs: AuditLogDTO[];
  total: number;
}) {
  const [logs, setLogs] = React.useState(initialLogs);
  const [total, setTotal] = React.useState(initialTotal);
  const [page, setPage] = React.useState(1);
  const [actionFilter, setActionFilter] = React.useState("");
  const [resourceFilter, setResourceFilter] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const requestIdRef = React.useRef(0);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const fetchLogs = React.useCallback(
    async (targetPage: number, action: string, resourceType: string) => {
      const reqId = ++requestIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(targetPage),
          limit: String(PAGE_SIZE),
        });
        if (action.trim()) params.set("action", action.trim());
        if (resourceType.trim()) params.set("resourceType", resourceType.trim());

        const res = await fetch(`/api/v1/admin/audit-logs?${params.toString()}`, {
          cache: "no-store",
        });
        const payload = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: AuditLogDTO[];
          meta?: { pagination?: { page: number; limit: number; total: number } };
          error?: { message?: string };
        } | null;

        if (reqId !== requestIdRef.current) return;

        if (!res.ok || !payload?.success || !payload.data) {
          setError(payload?.error?.message ?? "Failed to load audit logs.");
          return;
        }

        setLogs(payload.data);
        setTotal(payload.meta?.pagination?.total ?? payload.data.length);
        setPage(targetPage);
      } catch {
        if (reqId !== requestIdRef.current) return;
        setError("Network error while loading audit logs.");
      } finally {
        if (reqId === requestIdRef.current) setLoading(false);
      }
    },
    []
  );

  async function handleFilter(e: React.FormEvent) {
    e.preventDefault();
    await fetchLogs(1, actionFilter, resourceFilter);
  }

  async function handleReset() {
    setActionFilter("");
    setResourceFilter("");
    await fetchLogs(1, "", "");
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <Shield className="h-6 w-6" />
          Security Audit Logs
        </h1>
        <p className="text-sm text-slate-600" data-testid="audit-log-total">
          Immutable, PII-scrubbed audit trail ({total} records).
        </p>
      </div>

      <form onSubmit={handleFilter} className="flex flex-wrap gap-2">
        <Input
          className="max-w-xs"
          aria-label="Filter by action"
          placeholder="Action (e.g. payment.captured)"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
        />
        <Input
          className="max-w-xs"
          aria-label="Filter by resource type"
          placeholder="Target type (e.g. college)"
          value={resourceFilter}
          onChange={(e) => setResourceFilter(e.target.value)}
        />
        <Button type="submit" size="sm" disabled={loading}>
          <Search className="h-4 w-4" />
          Filter
        </Button>
        {(actionFilter || resourceFilter) && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => void handleReset()}
          >
            <RotateCcw className="h-4 w-4" />
            Reset
          </Button>
        )}
      </form>

      {error && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void fetchLogs(page, actionFilter, resourceFilter)}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Events</CardTitle>
          <CardDescription>
            Secrets and raw PII are automatically redacted prior to persistence.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {logs.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No audit logs matched your criteria.
            </p>
          ) : (
            logs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{log.actorRole}</Badge>
                    <span className="font-mono font-semibold text-slate-900">
                      {log.action}
                    </span>
                  </div>
                  <p className="text-slate-600">
                    Target: {log.targetType} ({log.targetId ?? "n/a"})
                  </p>
                </div>
                <span className="text-slate-500">
                  {new Date(log.createdAt).toLocaleString("en-IN")}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {totalPages > 1 && (
        <nav
          aria-label="Audit logs pagination"
          className="flex items-center justify-center gap-3"
        >
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading || page <= 1}
            onClick={() => void fetchLogs(page - 1, actionFilter, resourceFilter)}
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </Button>
          <span className="text-xs font-medium text-slate-600">
            Page {page} of {totalPages}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading || page >= totalPages}
            onClick={() => void fetchLogs(page + 1, actionFilter, resourceFilter)}
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </nav>
      )}
    </div>
  );
}
