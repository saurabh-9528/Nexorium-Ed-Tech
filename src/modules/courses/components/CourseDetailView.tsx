"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Lock, PlayCircle } from "lucide-react";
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
import type { CourseDetailDTO } from "@/modules/courses/types/courses.types";
import { PaidCourseCheckout } from "@/modules/payments/components/PaidCourseCheckout";
import { formatINR } from "@/modules/payments/lib/razorpay-checkout";

interface CourseDetailViewProps {
  course: CourseDetailDTO;
  studentId?: string;
  isAuthenticated: boolean;
  isEnrolled: boolean;
  isVerifiedStudent: boolean;
}

export function CourseDetailView({
  course,
  studentId,
  isAuthenticated,
  isEnrolled,
  isVerifiedStudent,
}: CourseDetailViewProps) {
  const router = useRouter();
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function handleFreeEnroll() {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/v1/enrollments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId: course.id }),
      });
      const payload = (await res.json()) as {
        success: boolean;
        error?: { message: string };
      };
      if (!res.ok || !payload.success) {
        setError(payload.error?.message ?? "Unable to enroll.");
        return;
      }
      router.push("/dashboard/courses");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Badge variant="secondary">{course.level}</Badge>
            <Badge variant={course.pricePaise === 0 ? "success" : "outline"}>
              {course.pricePaise === 0 ? "Free Course" : formatINR(course.pricePaise)}
            </Badge>
          </div>
          <h1 className="text-3xl font-bold text-slate-900">{course.title}</h1>
          {course.subtitle && <p className="text-slate-600">{course.subtitle}</p>}
        </div>

        <div>
          {isEnrolled ? (
            <Link href="/dashboard/courses">
              <Button>
                <CheckCircle2 className="h-4 w-4" />
                Continue Learning
              </Button>
            </Link>
          ) : !isAuthenticated ? (
            <Link href={`/login?next=/courses/${course.slug}`}>
              <Button>Sign in to Enroll</Button>
            </Link>
          ) : course.requiresVerifiedStudent && !isVerifiedStudent ? (
            <Link href="/dashboard/onboarding">
              <Button variant="outline">Verify College to Enroll</Button>
            </Link>
          ) : course.pricePaise > 0 ? (
            <PaidCourseCheckout
              key={course.id}
              studentId={studentId}
              courseId={course.id}
              courseTitle={course.title}
              pricePaise={course.pricePaise}
              onEnrolled={() => router.refresh()}
            />
          ) : (
            <Button onClick={handleFreeEnroll} disabled={loading}>
              {loading ? "Enrolling..." : "Enroll Free"}
            </Button>
          )}
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>About this course</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="whitespace-pre-line text-sm text-slate-700">
            {course.description}
          </p>
        </CardContent>
      </Card>

      <div className="space-y-4">
        <h2 className="text-xl font-semibold text-slate-900">Syllabus</h2>
        {course.modules.map((mod) => (
          <Card key={mod.id}>
            <CardHeader>
              <CardTitle className="text-base">{mod.title}</CardTitle>
              <CardDescription>{mod.lessons.length} lessons</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {mod.lessons.map((lesson) => (
                <div
                  key={lesson.id}
                  className="flex items-center justify-between rounded border px-3 py-2 text-sm"
                >
                  <div className="flex items-center gap-2">
                    {lesson.isLocked ? (
                      <Lock className="h-4 w-4 text-slate-400" />
                    ) : (
                      <PlayCircle className="h-4 w-4 text-emerald-600" />
                    )}
                    <span>{lesson.title}</span>
                    {lesson.isFreePreview && (
                      <Badge variant="outline">Preview</Badge>
                    )}
                  </div>
                  <span className="text-xs text-slate-500">
                    {lesson.contentType}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
