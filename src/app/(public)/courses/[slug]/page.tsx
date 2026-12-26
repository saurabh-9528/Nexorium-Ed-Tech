import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApiError } from "@/shared/lib/api-response";
import { Alert, AlertDescription, AlertTitle } from "@/shared/components/ui/alert";
import { JsonLd } from "@/shared/components/seo/JsonLd";
import {
  buildBreadcrumbSchema,
  buildCourseSchema,
} from "@/shared/lib/seo/json-ld";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { buildCanonicalUrl } from "@/shared/lib/seo/seo.config";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { getCourseDetailBySlug } from "@/modules/courses/services/courses.service";
import { getMyStudentProfile } from "@/modules/students/services/students.service";
import { defaultCoursesRepository } from "@/modules/courses/repositories/courses.repository";
import { CourseDetailView } from "@/modules/courses/components/CourseDetailView";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  try {
    const course = await getCourseDetailBySlug(slug, null);
    return buildPageMetadata({
      title: course.title,
      description: course.subtitle ?? course.description.slice(0, 160),
      path: `/courses/${course.slug}`,
      ogImageUrl: buildCanonicalUrl(`/courses/${course.slug}/opengraph-image`),
    });
  } catch {
    return buildPageMetadata({
      title: "Course Not Found",
      description: "Requested course was not found.",
      path: `/courses/${slug}`,
      noIndex: true,
    });
  }
}

export default async function PublicCourseDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  let viewer = null;
  try {
    viewer = await requireAuth();
  } catch {
    viewer = null;
  }

  let course;
  try {
    course = await getCourseDetailBySlug(slug, viewer);
  } catch (err) {
    if (err instanceof ApiError && err.statusCode === 404) {
      notFound();
    }
    console.error("[PUBLIC_COURSE_DETAIL_LOAD_FAILED]", { slug, err });
    return (
      <div className="mx-auto max-w-2xl px-6 py-16">
        <Alert variant="destructive" data-testid="course-detail-unavailable">
          <AlertTitle>Course Temporarily Unavailable</AlertTitle>
          <AlertDescription>
            We could not load this course due to a temporary service issue. Please try again shortly.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  let isEnrolled = false;
  let isVerifiedStudent = false;

  if (viewer) {
    isEnrolled = await defaultCoursesRepository.hasActiveEnrollment(
      course.id,
      viewer.userId
    );
    const sp = await getMyStudentProfile(viewer.userId);
    isVerifiedStudent = sp?.verificationStatus === "verified";
  }

  return (
    <>
      <JsonLd data={buildCourseSchema(course)} />
      <JsonLd
        data={buildBreadcrumbSchema([
          { name: "Home", path: "/" },
          { name: "Courses", path: "/courses" },
          { name: course.title, path: `/courses/${course.slug}` },
        ])}
      />
      <CourseDetailView
        course={course}
        studentId={viewer?.userId}
        isAuthenticated={Boolean(viewer)}
        isEnrolled={isEnrolled}
        isVerifiedStudent={isVerifiedStudent}
      />
    </>
  );
}
