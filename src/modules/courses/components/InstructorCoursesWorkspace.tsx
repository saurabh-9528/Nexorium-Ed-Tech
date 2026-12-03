"use client";

import * as React from "react";
import { Plus } from "lucide-react";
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
import type { CourseDTO } from "@/modules/courses/types/courses.types";

export function InstructorCoursesWorkspace({
  initialCourses,
}: {
  initialCourses: CourseDTO[];
}) {
  const [courses, setCourses] = React.useState(initialCourses);
  const [title, setTitle] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [pricePaise, setPricePaise] = React.useState("0");
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await fetch("/api/v1/courses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          slug,
          description,
          pricePaise: Number(pricePaise),
          status: "published",
        }),
      });
      const payload = (await res.json()) as {
        success: boolean;
        data?: CourseDTO;
        error?: { message: string };
      };
      if (!res.ok || !payload.success || !payload.data) {
        setError(payload.error?.message ?? "Failed to create course.");
        return;
      }
      setCourses((prev) => [payload.data!, ...prev]);
      setTitle("");
      setSlug("");
      setDescription("");
      setMessage(`Course "${payload.data.title}" created.`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Instructor Course Studio</h1>
        <p className="text-sm text-slate-600">
          Create courses, manage syllabus modules, and grade student submissions.
        </p>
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

      <Card>
        <CardHeader>
          <CardTitle>Create New Course</CardTitle>
        </CardHeader>
        <form onSubmit={handleCreateCourse}>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Title</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder="Full-Stack TypeScript"
              />
            </div>
            <div className="space-y-1">
              <Label>Slug</Label>
              <Input
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                required
                placeholder="full-stack-typescript"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Description</Label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                placeholder="Comprehensive production engineering curriculum..."
              />
            </div>
            <div className="space-y-1">
              <Label>Price (Paise, 0 = Free)</Label>
              <Input
                type="number"
                min={0}
                value={pricePaise}
                onChange={(e) => setPricePaise(e.target.value)}
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={loading}>
                <Plus className="h-4 w-4" />
                Create Course
              </Button>
            </div>
          </CardContent>
        </form>
      </Card>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">Your Courses</h2>
        {courses.map((c) => (
          <Card key={c.id}>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">{c.title}</CardTitle>
                <Badge variant="secondary">{c.status}</Badge>
              </div>
              <CardDescription>/{c.slug}</CardDescription>
            </CardHeader>
          </Card>
        ))}
      </div>
    </div>
  );
}
