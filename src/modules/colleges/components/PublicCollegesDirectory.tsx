"use client";

import * as React from "react";
import Link from "next/link";
import { Building2, ChevronLeft, ChevronRight, RefreshCw, RotateCcw, Search } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/shared/components/ui/alert";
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
import type { CollegeDTO } from "@/modules/colleges/types/colleges.types";

const DEFAULT_PAGE_SIZE = 24;

export function PublicCollegesDirectory({
  initialColleges,
  initialTotal,
  pageSize = DEFAULT_PAGE_SIZE,
  initialLoadError = false,
}: {
  initialColleges: CollegeDTO[];
  initialTotal?: number;
  pageSize?: number;
  initialLoadError?: boolean;
}) {
  const [colleges, setColleges] = React.useState(initialColleges);
  const [total, setTotal] = React.useState(initialTotal ?? initialColleges.length);
  const [page, setPage] = React.useState(1);
  const [q, setQ] = React.useState("");
  const [state, setState] = React.useState("");
  const [district, setDistrict] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(
    initialLoadError
      ? "Colleges directory is temporarily unavailable. Please try again shortly."
      : null
  );
  const [hasSearched, setHasSearched] = React.useState(false);
  const requestIdRef = React.useRef(0);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const fetchColleges = React.useCallback(
    async (targetPage: number, query: string, st: string, dist: string) => {
      const requestId = ++requestIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set("page", String(targetPage));
        params.set("limit", String(pageSize));
        if (query.trim()) params.set("q", query.trim());
        if (st.trim()) params.set("state", st.trim());
        if (dist.trim()) params.set("district", dist.trim());

        const res = await fetch(`/api/v1/colleges?${params.toString()}`);
        const payload = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: CollegeDTO[];
          meta?: { pagination?: { page: number; limit: number; total: number } };
          error?: { message?: string };
        } | null;

        if (requestId !== requestIdRef.current) return;

        if (!res.ok || !payload?.success || !payload.data) {
          setError(
            payload?.error?.message ??
              "Could not load colleges right now. Please try again."
          );
          return;
        }

        setColleges(payload.data);
        setTotal(payload.meta?.pagination?.total ?? payload.data.length);
        setPage(targetPage);
      } catch {
        if (requestId !== requestIdRef.current) return;
        setError("Network error while searching colleges. Check your connection and retry.");
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [pageSize]
  );

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setHasSearched(Boolean(q.trim() || state.trim() || district.trim()));
    await fetchColleges(1, q, state, district);
  }

  async function handleReset() {
    setQ("");
    setState("");
    setDistrict("");
    setHasSearched(false);
    await fetchColleges(1, "", "", "");
  }

  return (
    <main id="main-content" className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Indian Colleges &amp; Universities Directory
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Search partner and non-partner colleges across India, or request to list your campus.
          </p>
        </div>
        <Link
          href="/register"
          className="inline-flex h-10 items-center justify-center rounded-lg bg-[#047857] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#065F46]"
        >
          Register Your College / Join as Student
        </Link>
      </div>

      <form onSubmit={handleSearch} className="grid gap-3 sm:grid-cols-4">
        <Input
          aria-label="College name"
          placeholder="College name..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Input
          aria-label="State"
          placeholder="State (e.g. Maharashtra)"
          value={state}
          onChange={(e) => setState(e.target.value)}
        />
        <Input
          aria-label="District"
          placeholder="District"
          value={district}
          onChange={(e) => setDistrict(e.target.value)}
        />
        <div className="flex gap-2">
          <Button type="submit" disabled={loading} className="flex-1">
            <Search className="h-4 w-4" />
            {loading ? "Searching…" : "Search"}
          </Button>
          {(q || state || district || hasSearched) && (
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              aria-label="Reset college filters"
              onClick={() => void handleReset()}
            >
              <RotateCcw className="h-4 w-4" />
            </Button>
          )}
        </div>
      </form>

      {error && (
        <Alert variant="destructive" data-testid="colleges-error-alert">
          <AlertTitle>Unable to Load Colleges</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={() => void fetchColleges(page, q, state, district)}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {!error && total > 0 && (
        <p className="text-xs text-slate-500">
          Showing {colleges.length} of {total} colleges
          {totalPages > 1 ? ` · Page ${page} of ${totalPages}` : ""}
        </p>
      )}

      {colleges.length === 0 && !error ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            {hasSearched
              ? "No colleges matched your filter. Can't find your campus? Register and submit an unlisted college request!"
              : "No colleges are listed right now. Register and submit an unlisted college request!"}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {colleges.map((c) => (
            <Card key={c.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Building2 className="h-4 w-4 shrink-0 text-slate-700" />
                    {c.name}
                  </CardTitle>
                  <Badge variant={c.isPartner ? "success" : "secondary"}>
                    {c.isPartner ? "Partner" : "Listed"}
                  </Badge>
                </div>
                <CardDescription>
                  {c.universityName} • {c.district}, {c.state}
                </CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <nav
          aria-label="Colleges directory pagination"
          className="flex items-center justify-center gap-3 pt-2"
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading || page <= 1}
            onClick={() => void fetchColleges(page - 1, q, state, district)}
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </Button>
          <span className="text-xs font-medium text-slate-600">
            Page {page} of {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading || page >= totalPages}
            onClick={() => void fetchColleges(page + 1, q, state, district)}
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </nav>
      )}
    </main>
  );
}
