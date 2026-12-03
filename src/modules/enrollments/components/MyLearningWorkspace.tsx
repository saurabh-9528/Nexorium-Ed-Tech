"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, FileUp } from "lucide-react";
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
import type { CourseDetailDTO } from "@/modules/courses/types/courses.types";
import type { EnrollmentWithCourseDTO } from "@/modules/enrollments/types/enrollments.types";
import type { AssignmentDTO } from "@/modules/assessments/types/assessments.types";

interface EnrolledCourseBundle {
  enrollment: EnrollmentWithCourseDTO;
  course: CourseDetailDTO | null;
  assignments: AssignmentDTO[];
}

export function MyLearningWorkspace({
  initialItems,
}: {
  initialItems: EnrolledCourseBundle[];
}) {
  const [items, setItems] = React.useState(initialItems);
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
    setMessage("Assignment submitted successfully.");
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Learning</h1>
          <p className="text-sm text-slate-600">
            Track your enrolled courses, complete lessons, and submit assignments.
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
        items.map(({ enrollment, course, assignments }) => (
          <Card key={enrollment.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>{enrollment.courseTitle}</CardTitle>
                <div className="flex items-center gap-2">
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
              <CardDescription>Level: {enrollment.courseLevel}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {course?.modules.map((mod) => (
                <div key={mod.id} className="space-y-2">
                  <h3 className="text-sm font-semibold text-slate-900">{mod.title}</h3>
                  {mod.lessons.map((lesson) => (
                    <div
                      key={lesson.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm"
                    >
                      <div>
                        <p className="font-medium">{lesson.title}</p>
                        {lesson.playbackUrl && (
                          <p className="text-xs text-slate-500">
                            Stream: {lesson.playbackUrl}
                          </p>
                        )}
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleMarkComplete(course.id, lesson.id)}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Mark Complete
                      </Button>
                    </div>
                  ))}
                </div>
              ))}

              {assignments.length > 0 && (
                <div className="space-y-3 border-t pt-4">
                  <h3 className="text-sm font-semibold text-slate-900">Assignments</h3>
                  {assignments.map((a) => (
                    <div key={a.id} className="space-y-2 rounded border bg-slate-50 p-3">
                      <div className="flex items-center justify-between">
                        <p className="font-medium text-sm">{a.title}</p>
                        <Badge variant="outline">Max {a.maxScore} pts</Badge>
                      </div>
                      <p className="text-xs text-slate-600">{a.instructions}</p>
                      <Input
                        placeholder="Paste solution URL or notes..."
                        value={submissionText[a.id] ?? ""}
                        onChange={(e) =>
                          setSubmissionText((prev) => ({
                            ...prev,
                            [a.id]: e.target.value,
                          }))
                        }
                      />
                      {a.allowFileUpload && (
                        <Input
                          type="file"
                          onChange={(e) =>
                            setSubmissionFile((prev) => ({
                              ...prev,
                              [a.id]: e.target.files?.[0] ?? null,
                            }))
                          }
                        />
                      )}
                      <Button
                        size="sm"
                        onClick={() => handleSubmitAssignment(a.id)}
                      >
                        <FileUp className="h-4 w-4" />
                        Submit Assignment
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
