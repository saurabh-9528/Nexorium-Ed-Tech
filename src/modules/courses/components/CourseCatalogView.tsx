"use client";

import * as React from "react";
import Link from "next/link";
import { BookOpen, Search } from "lucide-react";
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

export function CourseCatalogView({
  initialCourses,
}: {
  initialCourses: CourseDTO[];
}) {
  const [courses, setCourses] = React.useState(initialCourses);
  const [q, setQ] = React.useState("");
  const [level, setLevel] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (level) params.set("level", level);
      const res = await fetch(`/api/v1/courses?${params.toString()}`);
      const payload = (await res.json()) as { success: boolean; data?: CourseDTO[] };
      if (res.ok && payload.success && payload.data) {
        setCourses(payload.data);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Nexorium Course Catalog
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Industry-aligned courses for students across India.
          </p>
        </div>
        <Link href="/dashboard">
          <Button variant="outline">Go to Dashboard</Button>
        </Link>
      </div>

      <form onSubmit={handleSearch} className="flex flex-wrap gap-3">
        <Input
          className="max-w-sm"
          placeholder="Search courses..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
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
          Filter
        </Button>
      </form>

      {courses.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            No published courses matched your search.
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
                <Link href={`/courses/${course.slug}`} className="w-full">
                  <Button className="w-full">
                    <BookOpen className="h-4 w-4" />
                    View Syllabus
                  </Button>
                </Link>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
