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
import type {
  CourseDTO,
  CourseLevel,
  CourseStatus,
} from "@/modules/courses/types/courses.types";
import { InstructorCurriculumPanel } from "@/modules/courses/components/InstructorCurriculumPanel";
import { InstructorAssignmentsPanel } from "@/modules/assessments/components/InstructorAssignmentsPanel";

type ActiveTab = "curriculum" | "assignments";

function formatPriceLabel(pricePaise: number): string {
  if (!pricePaise || pricePaise <= 0) return "Free";
  return `₹${(pricePaise / 100).toLocaleString("en-IN")}`;
}

export function InstructorCoursesWorkspace({
  initialCourses,
}: {
  initialCourses: CourseDTO[];
}) {
  const [courses, setCourses] = React.useState(initialCourses);
  const [selectedCourseId, setSelectedCourseId] = React.useState<string | null>(null);
  const [activeTab, setActiveTab] = React.useState<ActiveTab>("curriculum");

  const [title, setTitle] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [level, setLevel] = React.useState<CourseLevel>("beginner");
  const [status, setStatus] = React.useState<CourseStatus>("draft");
  const [pricePaise, setPricePaise] = React.useState("0");
  const [error, setError] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function handleCreateCourse(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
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
          level,
          pricePaise: Number(pricePaise),
          status,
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
      setSelectedCourseId(payload.data.id);
      setActiveTab("curriculum");
      setTitle("");
      setSlug("");
      setDescription("");
      setPricePaise("0");
      setStatus("draft");
      setMessage(`Course "${payload.data.title}" created.`);
    } catch {
      setError("Unable to create course right now. Your input is preserved.");
    } finally {
      setLoading(false);
    }
  }

  function toggleCoursePanel(courseId: string, tab: ActiveTab) {
    if (selectedCourseId === courseId && activeTab === tab) {
      setSelectedCourseId(null);
      return;
    }
    setSelectedCourseId(courseId);
    setActiveTab(tab);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Instructor Course Studio</h1>
        <p className="text-sm text-slate-600">
          Create courses, build syllabus modules and lessons, and grade student submissions.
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
              <Label htmlFor="course-title">Title</Label>
              <Input
                id="course-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder="Full-Stack TypeScript"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="course-slug">Slug</Label>
              <Input
                id="course-slug"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                required
                placeholder="full-stack-typescript"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="course-desc">Description</Label>
              <Input
                id="course-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                placeholder="Comprehensive production engineering curriculum..."
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="course-level">Difficulty Level</Label>
              <select
                id="course-level"
                className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                value={level}
                onChange={(e) => setLevel(e.target.value as CourseLevel)}
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="course-status">Initial Status</Label>
              <select
                id="course-status"
                className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                value={status}
                onChange={(e) => setStatus(e.target.value as CourseStatus)}
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="course-price">Price (Paise, 0 = Free)</Label>
              <Input
                id="course-price"
                type="number"
                min={0}
                value={pricePaise}
                onChange={(e) => setPricePaise(e.target.value)}
              />
            </div>
            <div className="flex items-end">
              <Button type="submit" disabled={loading}>
                <Plus className="h-4 w-4" />
                {loading ? "Creating…" : "Create Course"}
              </Button>
            </div>
          </CardContent>
        </form>
      </Card>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">Your Courses</h2>
        {courses.length === 0 ? (
          <Card>
            <CardContent
              className="py-8 text-center text-sm text-slate-500"
              data-testid="empty-courses-state"
            >
              You have not created any courses yet.
            </CardContent>
          </Card>
        ) : (
          courses.map((c) => {
            const isSelected = selectedCourseId === c.id;
            return (
              <Card key={c.id} data-testid={`instructor-course-card-${c.id}`}>
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <CardTitle className="text-base break-words">{c.title}</CardTitle>
                      <CardDescription className="break-all">/{c.slug}</CardDescription>
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <Badge variant="outline">{c.level}</Badge>
                        <Badge variant="outline">{formatPriceLabel(c.pricePaise)}</Badge>
                        <Badge variant={c.status === "published" ? "success" : "secondary"}>
                          {c.status}
                        </Badge>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={isSelected && activeTab === "curriculum" ? "default" : "outline"}
                        onClick={() => toggleCoursePanel(c.id, "curriculum")}
                        data-testid={`manage-curriculum-${c.id}`}
                      >
                        {isSelected && activeTab === "curriculum"
                          ? "Hide Curriculum"
                          : "Manage Curriculum"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={isSelected && activeTab === "assignments" ? "default" : "outline"}
                        onClick={() => toggleCoursePanel(c.id, "assignments")}
                        data-testid={`manage-assignments-${c.id}`}
                      >
                        {isSelected && activeTab === "assignments"
                          ? "Hide Assignments"
                          : "Manage Assignments"}
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                {isSelected && (
                  <CardContent>
                    {activeTab === "curriculum" ? (
                      <InstructorCurriculumPanel
                        key={c.id}
                        course={c}
                        onCourseUpdated={(updated) =>
                          setCourses((prev) =>
                            prev.map((row) => (row.id === updated.id ? updated : row))
                          )
                        }
                      />
                    ) : (
                      <InstructorAssignmentsPanel
                        key={c.id}
                        courseId={c.id}
                        courseTitle={c.title}
                      />
                    )}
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
