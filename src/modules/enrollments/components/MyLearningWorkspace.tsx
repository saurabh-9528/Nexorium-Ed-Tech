"use client";

import * as React from "react";
import Link from "next/link";
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Video,
} from "lucide-react";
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
import type { CourseDetailDTO, LessonDTO } from "@/modules/courses/types/courses.types";
import type { EnrollmentWithCourseDTO } from "@/modules/enrollments/types/enrollments.types";
import type {
  AssignmentDTO,
  StudentAssignmentSubmissionResponse,
  StudentSubmissionViewDTO,
} from "@/modules/assessments/types/assessments.types";
import { AssignmentSubmissionCard } from "@/modules/assessments/components/AssignmentSubmissionCard";
import { LessonVideoPlayer } from "@/modules/enrollments/components/LessonVideoPlayer";

interface EnrolledCourseBundle {
  enrollment: EnrollmentWithCourseDTO;
  course: CourseDetailDTO | null;
  assignments: AssignmentDTO[];
  submissionsByAssignment?: Record<string, StudentSubmissionViewDTO>;
}

function flattenLessons(course: CourseDetailDTO | null): LessonDTO[] {
  if (!course) return [];
  const mods = [...course.modules].sort((a, b) => a.sortOrder - b.sortOrder);
  return mods.flatMap((m) => [...m.lessons].sort((a, b) => a.sortOrder - b.sortOrder));
}

export function MyLearningWorkspace({
  initialItems,
}: {
  initialItems: EnrolledCourseBundle[];
}) {
  const [items, setItems] = React.useState(initialItems);
  const [activeLessonByCourse, setActiveLessonByCourse] = React.useState<
    Record<string, string>
  >(() => {
    const map: Record<string, string> = {};
    for (const item of initialItems) {
      const first = flattenLessons(item.course)[0];
      if (first) map[item.enrollment.courseId] = first.id;
    }
    return map;
  });
  const [completedLessonIds, setCompletedLessonIds] = React.useState<
    Record<string, boolean>
  >({});
  const [submissionText, setSubmissionText] = React.useState<Record<string, string>>({});
  const [submissionFile, setSubmissionFile] = React.useState<Record<string, File | null>>(
    {}
  );
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function handleMarkComplete(courseId: string, lessonId: string) {
    setError(null);
    setMessage(null);
    const res = await fetch(
      `/api/v1/enrollments/${courseId}/lessons/${lessonId}/complete`,
      { method: "POST" }
    );
    const payload = (await res.json()) as {
      success: boolean;
      data?: { progressPercent: number; status: "active" | "completed" | "revoked" };
      error?: { message: string };
    };
    if (!res.ok || !payload.success || !payload.data) {
      setError(payload.error?.message ?? "Could not update progress.");
      return;
    }

    setCompletedLessonIds((prev) => ({ ...prev, [lessonId]: true }));
    setItems((prev) =>
      prev.map((item) =>
        item.enrollment.courseId === courseId
          ? {
              ...item,
              enrollment: {
                ...item.enrollment,
                progressPercent: payload.data!.progressPercent,
                status: payload.data!.status,
              },
            }
          : item
      )
    );
    setMessage(`Progress updated to ${payload.data.progressPercent}%.`);
  }

  async function handleClaimCertificate(courseId: string) {
    setError(null);
    setMessage(null);
    const res = await fetch("/api/v1/certificates/issue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId }),
    });
    const payload = (await res.json()) as {
      success: boolean;
      data?: { certificateNumber: string; verificationCode: string };
      error?: { message: string };
    };
    if (!res.ok || !payload.success || !payload.data) {
      setError(payload.error?.message ?? "Unable to issue certificate.");
      return;
    }
    setMessage(
      `Certificate ${payload.data.certificateNumber} issued! View it in My Certificates.`
    );
  }

  async function refreshAssignmentSubmission(assignmentId: string) {
    const res = await fetch(
      `/api/v1/assessments/${encodeURIComponent(assignmentId)}/submission/me`,
      { method: "GET", cache: "no-store", headers: { Accept: "application/json" } }
    );
    const payload = (await res.json().catch(() => null)) as {
      success?: boolean;
      data?: StudentAssignmentSubmissionResponse;
    } | null;
    if (!res.ok || !payload?.success || !payload.data?.submission) return;
    const updatedSubmission = payload.data.submission;
    setItems((prev) =>
      prev.map((item) => ({
        ...item,
        submissionsByAssignment: {
          ...(item.submissionsByAssignment ?? {}),
          [assignmentId]: updatedSubmission,
        },
      }))
    );
  }

  async function handleSubmitAssignment(assignmentId: string) {
    setError(null);
    setMessage(null);
    const formData = new FormData();
    const text = submissionText[assignmentId] ?? "";
    if (text.trim()) formData.append("submissionText", text.trim());
    const file = submissionFile[assignmentId];
    if (file) formData.append("file", file);

    const res = await fetch(`/api/v1/assessments/${assignmentId}/submit`, {
      method: "POST",
      body: formData,
    });
    const payload = (await res.json()) as {
      success: boolean;
      error?: { message: string };
    };
    if (!res.ok || !payload.success) {
      setError(payload.error?.message ?? "Assignment submission failed.");
      return;
    }
    await refreshAssignmentSubmission(assignmentId);
    setMessage("Assignment submitted successfully.");
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Learning</h1>
          <p className="text-sm text-slate-600">
            Watch lessons, track progress, and complete course assignments.
          </p>
        </div>
        <Link href="/courses">
          <Button variant="outline">Browse Catalog</Button>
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

      {items.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            You are not enrolled in any courses yet.
          </CardContent>
        </Card>
      ) : (
        items.map(({ enrollment, course, assignments, submissionsByAssignment }) => {
          const orderedLessons = flattenLessons(course);
          const activeLessonId =
            activeLessonByCourse[enrollment.courseId] ?? orderedLessons[0]?.id ?? null;
          const activeIndex = orderedLessons.findIndex((l) => l.id === activeLessonId);
          const activeLesson = activeIndex >= 0 ? orderedLessons[activeIndex]! : null;
          const prevLesson = activeIndex > 0 ? orderedLessons[activeIndex - 1]! : null;
          const nextLesson =
            activeIndex >= 0 && activeIndex < orderedLessons.length - 1
              ? orderedLessons[activeIndex + 1]!
              : null;

          return (
            <Card key={enrollment.id} data-testid={`learning-course-${enrollment.courseId}`}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <CardTitle className="break-words">{enrollment.courseTitle}</CardTitle>
                    <CardDescription>Level: {enrollment.courseLevel}</CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={enrollment.status === "completed" ? "success" : "secondary"}
                    >
                      {enrollment.progressPercent}% ({enrollment.status})
                    </Badge>
                    {enrollment.status === "completed" &&
                      enrollment.progressPercent === 100 && (
                        <Button
                          size="sm"
                          onClick={() => handleClaimCertificate(enrollment.courseId)}
                        >
                          Claim Certificate
                        </Button>
                      )}
                  </div>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-slate-900 transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, enrollment.progressPercent))}%` }}
                  />
                </div>
              </CardHeader>

              <CardContent className="space-y-6">
                {course && orderedLessons.length > 0 && activeLesson && (
                  <div className="grid gap-6 lg:grid-cols-3">
                    {/* Main Active Lesson Panel */}
                    <div className="min-w-0 space-y-4 lg:col-span-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2
                            className="text-base font-semibold text-slate-900 break-words"
                            data-testid="active-lesson-title"
                          >
                            {activeLesson.title}
                          </h2>
                          <Badge variant="outline">{activeLesson.contentType}</Badge>
                          {completedLessonIds[activeLesson.id] && (
                            <Badge variant="success">Completed</Badge>
                          )}
                        </div>
                      </div>

                      {activeLesson.contentType === "video" && (
                        <LessonVideoPlayer
                          key={`${course.id}:${activeLesson.id}`}
                          courseId={course.id}
                          lessonId={activeLesson.id}
                          lessonTitle={activeLesson.title}
                          hasVideo={Boolean(activeLesson.muxPlaybackId)}
                          durationSeconds={activeLesson.durationSeconds}
                        />
                      )}

                      {activeLesson.markdownContent && (
                        <div
                          className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800 whitespace-pre-wrap break-words"
                          data-testid="lesson-article-content"
                        >
                          {activeLesson.markdownContent}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!prevLesson}
                            onClick={() =>
                              prevLesson &&
                              setActiveLessonByCourse((prev) => ({
                                ...prev,
                                [enrollment.courseId]: prevLesson.id,
                              }))
                            }
                            data-testid="prev-lesson-button"
                          >
                            <ChevronLeft className="h-4 w-4" />
                            Previous
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={!nextLesson}
                            onClick={() =>
                              nextLesson &&
                              setActiveLessonByCourse((prev) => ({
                                ...prev,
                                [enrollment.courseId]: nextLesson.id,
                              }))
                            }
                            data-testid="next-lesson-button"
                          >
                            Next
                            <ChevronRight className="h-4 w-4" />
                          </Button>
                        </div>

                        <Button
                          type="button"
                          size="sm"
                          variant={completedLessonIds[activeLesson.id] ? "outline" : "default"}
                          onClick={() => handleMarkComplete(course.id, activeLesson.id)}
                          data-testid="mark-lesson-complete-button"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          {completedLessonIds[activeLesson.id]
                            ? "Completed"
                            : "Mark Complete"}
                        </Button>
                      </div>
                    </div>

                    {/* Curriculum Sidebar */}
                    <aside
                      className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3"
                      aria-label="Course curriculum"
                      data-testid="curriculum-sidebar"
                    >
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                        Curriculum
                      </p>
                      {[...course.modules]
                        .sort((a, b) => a.sortOrder - b.sortOrder)
                        .map((mod) => (
                          <div key={mod.id} className="space-y-1.5">
                            <p className="text-xs font-semibold text-slate-900 break-words">
                              {mod.sortOrder}. {mod.title}
                            </p>
                            <ul className="space-y-1">
                              {[...mod.lessons]
                                .sort((a, b) => a.sortOrder - b.sortOrder)
                                .map((lesson) => {
                                  const isActive = lesson.id === activeLesson.id;
                                  const isDone = Boolean(completedLessonIds[lesson.id]);
                                  return (
                                    <li key={lesson.id}>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setActiveLessonByCourse((prev) => ({
                                            ...prev,
                                            [enrollment.courseId]: lesson.id,
                                          }))
                                        }
                                        className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${
                                          isActive
                                            ? "border-slate-900 bg-white font-medium text-slate-900"
                                            : "border-transparent bg-transparent text-slate-700 hover:border-slate-200 hover:bg-white"
                                        }`}
                                        data-testid={`sidebar-lesson-${lesson.id}`}
                                      >
                                        <span className="flex min-w-0 items-center gap-1.5">
                                          {lesson.contentType === "video" ? (
                                            <Video className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                          ) : lesson.contentType === "article" ? (
                                            <BookOpen className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                          ) : (
                                            <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                          )}
                                          <span className="truncate">{lesson.title}</span>
                                        </span>
                                        {isDone && (
                                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                                        )}
                                      </button>
                                    </li>
                                  );
                                })}
                            </ul>
                          </div>
                        ))}
                    </aside>
                  </div>
                )}

                {assignments.length > 0 && (
                  <div className="space-y-3 border-t pt-4">
                    <h3 className="text-sm font-semibold text-slate-900">Assignments</h3>
                    {assignments.map((a) => (
                      <AssignmentSubmissionCard
                        key={a.id}
                        assignment={a}
                        submission={submissionsByAssignment?.[a.id] ?? null}
                        submissionText={submissionText[a.id] ?? ""}
                        onSubmissionTextChange={(value) =>
                          setSubmissionText((prev) => ({ ...prev, [a.id]: value }))
                        }
                        onFileChange={(file) =>
                          setSubmissionFile((prev) => ({ ...prev, [a.id]: file }))
                        }
                        onSubmit={() => handleSubmitAssignment(a.id)}
                        onRefreshSubmission={() => refreshAssignmentSubmission(a.id)}
                      />
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
