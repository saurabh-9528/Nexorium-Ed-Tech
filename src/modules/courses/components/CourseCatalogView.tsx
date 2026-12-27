"use client";

import * as React from "react";
import Link from "next/link";
import { BookOpen, ChevronLeft, ChevronRight, RefreshCw, RotateCcw, Search } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { Input } from "@/shared/components/ui/input";
import type { CourseDTO } from "@/modules/courses/types/courses.types";

const DEFAULT_PAGE_SIZE = 12;

interface CourseCatalogViewProps {
  initialCourses: CourseDTO[];
  initialTotal?: number;
  pageSize?: number;
  initialLoadError?: boolean;
}

export function CourseCatalogView({
  initialCourses,
  initialTotal,
  pageSize = DEFAULT_PAGE_SIZE,
  initialLoadError = false,
}: CourseCatalogViewProps) {
  const [courses, setCourses] = React.useState(initialCourses);
  const [total, setTotal] = React.useState(initialTotal ?? initialCourses.length);
  const [page, setPage] = React.useState(1);
  const [q, setQ] = React.useState("");
  const [level, setLevel] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(
    initialLoadError
      ? "Courses are temporarily unavailable. Please try again shortly."
      : null
  );
  const [hasSearched, setHasSearched] = React.useState(false);
  const requestIdRef = React.useRef(0);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const fetchCourses = React.useCallback(
    async (targetPage: number, query: string, selectedLevel: string) => {
      const requestId = ++requestIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set("page", String(targetPage));
        params.set("limit", String(pageSize));
        if (query.trim()) params.set("q", query.trim());
        if (selectedLevel) params.set("level", selectedLevel);

        const res = await fetch(`/api/v1/courses?${params.toString()}`);
        const payload = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: CourseDTO[];
          meta?: { pagination?: { page: number; limit: number; total: number } };
          error?: { message?: string };
        } | null;

        if (requestId !== requestIdRef.current) return;

        if (!res.ok || !payload?.success || !payload.data) {
          setError(
            payload?.error?.message ??
              "Could not load courses right now. Please try again."
          );
          return;
        }

        setCourses(payload.data);
        setTotal(payload.meta?.pagination?.total ?? payload.data.length);
        setPage(targetPage);
      } catch {
        if (requestId !== requestIdRef.current) return;
        setError("Network error while loading courses. Check your connection and retry.");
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
    setHasSearched(Boolean(q.trim() || level));
    await fetchCourses(1, q, level);
  }

  async function handleReset() {
    setQ("");
    setLevel("");
    setHasSearched(false);
    await fetchCourses(1, "", "");
  }

  return (
    <main id="main-content" className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Nexorium Course Catalog
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Industry-aligned courses for students across India.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 bg-white px-4 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-50"
        >
          Go to Dashboard
        </Link>
      </div>

      <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-3">
        <Input
          className="max-w-sm"
          aria-label="Search courses"
          placeholder="Search courses..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          aria-label="Filter by level"
          value={level}
          onChange={(e) => setLevel(e.target.value)}
          className="h-10 rounded-md border border-slate-200 bg-white px-3 text-sm"
        >
          <option value="">All Levels</option>
          <option value="beginner">Beginner</option>
          <option value="intermediate">Intermediate</option>
          <option value="advanced">Advanced</option>
        </select>
        <Button type="submit" disabled={loading}>
          <Search className="h-4 w-4" />
          {loading ? "Loading…" : "Filter"}
        </Button>
        {(q || level || hasSearched) && (
          <Button type="button" variant="outline" disabled={loading} onClick={() => void handleReset()}>
            <RotateCcw className="h-4 w-4" />
            Reset
          </Button>
        )}
      </form>

      {error && (
        <Alert variant="destructive" data-testid="catalog-error-alert">
          <AlertTitle>Unable to Load Courses</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={() => void fetchCourses(page, q, level)}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {!error && total > 0 && (
        <p className="text-xs text-slate-500" data-testid="catalog-result-count">
          Showing {courses.length} of {total} published {total === 1 ? "course" : "courses"}
          {totalPages > 1 ? ` · Page ${page} of ${totalPages}` : ""}
        </p>
      )}

      {courses.length === 0 && !error ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500" data-testid="catalog-empty-state">
            {hasSearched
              ? "No published courses matched your search criteria."
              : "No published courses are available right now."}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {courses.map((course) => (
            <Card key={course.id} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="secondary">{course.level}</Badge>
                  <Badge variant={course.pricePaise === 0 ? "success" : "outline"}>
                    {course.pricePaise === 0
                      ? "Free"
                      : `₹${(course.pricePaise / 100).toFixed(0)}`}
                  </Badge>
                </div>
                <CardTitle className="mt-2 text-lg">{course.title}</CardTitle>
                {course.subtitle && (
                  <CardDescription>{course.subtitle}</CardDescription>
                )}
              </CardHeader>
              <CardContent>
                <p className="line-clamp-3 text-sm text-slate-600">
                  {course.description}
                </p>
              </CardContent>
              <CardFooter>
                <Link
                  href={`/courses/${course.slug}`}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[#047857] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#065F46]"
                >
                  <BookOpen className="h-4 w-4" />
                  View Syllabus
                </Link>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <nav
          aria-label="Course catalog pagination"
          className="flex items-center justify-center gap-3 pt-2"
          data-testid="catalog-pagination"
        >
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loading || page <= 1}
            onClick={() => void fetchCourses(page - 1, q, level)}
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
            onClick={() => void fetchCourses(page + 1, q, level)}
          >
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        </nav>
      )}
    </main>
  );
}
