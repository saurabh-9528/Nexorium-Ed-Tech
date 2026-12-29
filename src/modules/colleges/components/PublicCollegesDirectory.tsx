"use client";

import * as React from "react";
import Link from "next/link";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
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
  const [category, setCategory] = React.useState("");
  const [partner, setPartner] = React.useState("");
  const [universityName, setUniversityName] = React.useState("");
  const [filtersOpen, setFiltersOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(
    initialLoadError
      ? "Colleges directory is temporarily unavailable. Please try again shortly."
      : null
  );
  const [hasSearched, setHasSearched] = React.useState(false);
  const abortRef = React.useRef<AbortController | null>(null);
  const isFirstRender = React.useRef(true);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const fetchColleges = React.useCallback(
    async (
      targetPage: number,
      opts: {
        query: string;
        st: string;
        dist: string;
        cat: string;
        part: string;
        univ: string;
      }
    ) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set("page", String(targetPage));
        params.set("limit", String(pageSize));
        if (opts.query.trim()) params.set("q", opts.query.trim());
        if (opts.st.trim()) params.set("state", opts.st.trim());
        if (opts.dist.trim()) params.set("district", opts.dist.trim());
        if (opts.cat) params.set("institutionCategory", opts.cat);
        if (opts.part === "true" || opts.part === "false") {
          params.set("isPartner", opts.part);
        }
        if (opts.univ.trim()) params.set("universityName", opts.univ.trim());

        const res = await fetch(`/api/v1/colleges?${params.toString()}`, {
          signal: controller.signal,
        });
        const payload = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: CollegeDTO[];
          meta?: { pagination?: { page: number; limit: number; total: number } };
          error?: { message?: string };
        } | null;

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
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        setError("Network error while searching colleges. Check your connection and retry.");
      } finally {
        if (abortRef.current === controller) {
          setLoading(false);
        }
      }
    },
    [pageSize]
  );

  // 300ms debounced search-as-you-type
  React.useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const timer = setTimeout(() => {
      setHasSearched(
        Boolean(
          q.trim() ||
            state.trim() ||
            district.trim() ||
            category ||
            partner ||
            universityName.trim()
        )
      );
      void fetchColleges(1, {
        query: q,
        st: state,
        dist: district,
        cat: category,
        part: partner,
        univ: universityName,
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [q, state, district, category, partner, universityName, fetchColleges]);

  React.useEffect(() => () => abortRef.current?.abort(), []);

  function currentOpts() {
    return {
      query: q,
      st: state,
      dist: district,
      cat: category,
      part: partner,
      univ: universityName,
    };
  }

  function handleReset() {
    setQ("");
    setState("");
    setDistrict("");
    setCategory("");
    setPartner("");
    setUniversityName("");
    setHasSearched(false);
  }

  const activeFilters = [
    q.trim() ? { label: `Search: ${q.trim()}`, clear: () => setQ("") } : null,
    state.trim() ? { label: `State: ${state.trim()}`, clear: () => setState("") } : null,
    district.trim() ? { label: `District: ${district.trim()}`, clear: () => setDistrict("") } : null,
    category ? { label: `Category: ${category}`, clear: () => setCategory("") } : null,
    partner ? { label: partner === "true" ? "Partner only" : "Non-partner", clear: () => setPartner("") } : null,
    universityName.trim() ? { label: `University: ${universityName.trim()}`, clear: () => setUniversityName("") } : null,
  ].filter(Boolean) as Array<{ label: string; clear: () => void }>;

  return (
    <main id="main-content" className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Indian Colleges &amp; Universities Directory
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Search by institution name, AISHE code, university, city, district, or state.
          </p>
        </div>
        <Link
          href="/register"
          className="inline-flex h-10 items-center justify-center rounded-lg bg-[#047857] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#065F46]"
        >
          Register Your College / Join as Student
        </Link>
      </div>

      {/* Primary search bar + mobile filter toggle */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void fetchColleges(1, currentOpts());
        }}
        className="flex flex-wrap gap-2.5"
      >
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <Input
            aria-label="Search colleges, universities, AISHE code, or location"
            placeholder="Name, AISHE code, acronym, city, or university..."
            className="pl-9 pr-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQ("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
        <Button type="submit" disabled={loading}>
          {loading ? "Searching…" : "Search"}
        </Button>
        <Button
          type="button"
          variant="outline"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((v) => !v)}
          className="sm:hidden"
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          Filters
        </Button>
        {activeFilters.length > 0 && (
          <Button
            type="button"
            variant="outline"
            disabled={loading}
            aria-label="Clear all filters"
            onClick={handleReset}
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Clear
          </Button>
        )}
      </form>

      {/* Filter bar (always visible on sm+, toggleable on mobile) */}
      <div
        className={`${filtersOpen ? "grid" : "hidden"} gap-3 rounded-xl border border-[#E7E5E4] bg-white p-4 sm:grid sm:grid-cols-2 lg:grid-cols-5`}
      >
        <Input
          aria-label="State"
          placeholder="State"
          value={state}
          onChange={(e) => {
            setState(e.target.value);
            if (!e.target.value.trim()) setDistrict("");
          }}
        />
        <Input
          aria-label="District"
          placeholder="District"
          value={district}
          onChange={(e) => setDistrict(e.target.value)}
        />
        <select
          aria-label="Institution category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="h-10 rounded-lg border border-[#E7E5E4] bg-white px-3 text-sm text-[#1C1917] focus:border-[#047857] focus:outline-none focus:ring-2 focus:ring-[#047857]/20"
        >
          <option value="">All categories</option>
          <option value="college">College</option>
          <option value="university">University</option>
          <option value="standalone">Standalone</option>
        </select>
        <select
          aria-label="Partner status"
          value={partner}
          onChange={(e) => setPartner(e.target.value)}
          className="h-10 rounded-lg border border-[#E7E5E4] bg-white px-3 text-sm text-[#1C1917] focus:border-[#047857] focus:outline-none focus:ring-2 focus:ring-[#047857]/20"
        >
          <option value="">All statuses</option>
          <option value="true">Partner only</option>
          <option value="false">Non-partner</option>
        </select>
        <Input
          aria-label="Affiliated university"
          placeholder="Affiliated university"
          value={universityName}
          onChange={(e) => setUniversityName(e.target.value)}
        />
      </div>

      {/* Active filter chips */}
      {activeFilters.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Active filters">
          {activeFilters.map((f) => (
            <button
              key={f.label}
              type="button"
              onClick={f.clear}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1 text-xs font-medium text-[#065F46] hover:bg-[#D1FAE5]"
            >
              {f.label}
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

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
              onClick={() => void fetchColleges(page, currentOpts())}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {!error && total > 0 && (
        <p className="text-xs text-slate-500">
          Showing {colleges.length} of {total} institutions
          {totalPages > 1 ? ` · Page ${page} of ${totalPages}` : ""}
        </p>
      )}

      {colleges.length === 0 && !error ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            {hasSearched
              ? "No institutions matched your filters. Try clearing filters or submit an unlisted college request during registration."
              : "No institutions are listed right now. Register and submit an unlisted college request."}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {colleges.map((c) => (
            <Card key={c.id} className="flex flex-col">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="flex items-start gap-2 text-base leading-snug">
                    <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-[#047857]" aria-hidden="true" />
                    <span>{c.name}</span>
                  </CardTitle>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {c.isPartner && <Badge variant="success">Partner</Badge>}
                    {c.institutionCategory && (
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {c.institutionCategory}
                      </Badge>
                    )}
                  </div>
                </div>
                <CardDescription>
                  {c.aisheCode ? `${c.aisheCode} · ` : ""}
                  {c.universityName
                    ? `${c.universityName} · ${c.district}, ${c.state}`
                    : `${c.district}, ${c.state}`}
                </CardDescription>
                {c.websiteUrl && (
                  <a
                    href={c.websiteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#047857] hover:underline"
                  >
                    Official website
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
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
            onClick={() => void fetchColleges(page - 1, currentOpts())}
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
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
            onClick={() => void fetchColleges(page + 1, currentOpts())}
          >
            Next
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </nav>
      )}
    </main>
  );
}
