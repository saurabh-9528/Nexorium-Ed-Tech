import { redirect } from "next/navigation";
import { requireRole } from "@/modules/auth/services/auth-guard.service";
import { listInstructorCourses } from "@/modules/courses/services/courses.service";
import { InstructorCoursesWorkspace } from "@/modules/courses/components/InstructorCoursesWorkspace";

export default async function InstructorCoursesPage() {
  let actor;
  try {
    actor = await requireRole(["instructor", "platform_admin", "super_admin"]);
  } catch {
    redirect("/dashboard");
  }

  const courses = await listInstructorCourses(actor.userId);
  return <InstructorCoursesWorkspace initialCourses={courses} />;
}
