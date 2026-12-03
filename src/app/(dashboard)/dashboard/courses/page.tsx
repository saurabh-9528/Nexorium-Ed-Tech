import { redirect } from "next/navigation";
import { requireAuth } from "@/modules/auth/services/auth-guard.service";
import { getCourseDetailBySlug } from "@/modules/courses/services/courses.service";
import { getMyEnrollments } from "@/modules/enrollments/services/enrollments.service";
import { listCourseAssignments } from "@/modules/assessments/services/assessments.service";
import { MyLearningWorkspace } from "@/modules/enrollments/components/MyLearningWorkspace";

export default async function DashboardCoursesPage() {
  let ctx;
  try {
    ctx = await requireAuth();
  } catch {
    redirect("/login");
  }

  const enrollments = await getMyEnrollments(ctx.userId);
  const bundles = await Promise.all(
    enrollments.map(async (enrollment) => {
      const [course, assignments] = await Promise.all([
        enrollment.courseSlug
          ? getCourseDetailBySlug(enrollment.courseSlug, ctx).catch(() => null)
          : Promise.resolve(null),
        listCourseAssignments(ctx, enrollment.courseId).catch(() => []),
      ]);
      return { enrollment, course, assignments };
    })
  );

  return <MyLearningWorkspace initialItems={bundles} />;
}
