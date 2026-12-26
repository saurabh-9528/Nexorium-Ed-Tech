import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  EnrollmentDTO,
  EnrollmentStatus,
  EnrollmentWithCourseDTO,
  LessonPlaybackProgressDTO,
} from "@/modules/enrollments/types/enrollments.types";

function mapEnrollmentRow(row: Record<string, unknown>): EnrollmentDTO {
  return {
    id: row.id as string,
    studentId: row.student_id as string,
    courseId: row.course_id as string,
    status: row.status as EnrollmentStatus,
    progressPercent: Number(row.progress_percent ?? 0),
    enrolledAt: row.enrolled_at as string,
    completedAt: (row.completed_at as string | null) ?? null,
  };
}

export interface EnrollmentsRepository {
  getCourseGateInfo(courseId: string): Promise<{
    id: string;
    status: string;
    pricePaise: number;
    requiresVerifiedStudent: boolean;
  } | null>;
  getStudentVerificationStatus(userId: string): Promise<string | null>;
  getEnrollment(studentId: string, courseId: string): Promise<EnrollmentDTO | null>;
  createEnrollment(studentId: string, courseId: string): Promise<EnrollmentDTO>;
  listStudentEnrollments(studentId: string): Promise<EnrollmentWithCourseDTO[]>;
  isLessonInCourse(courseId: string, lessonId: string): Promise<boolean>;
  markLessonCompleted(enrollmentId: string, lessonId: string): Promise<void>;
  getLessonProgress?(
    enrollmentId: string,
    lessonId: string
  ): Promise<LessonPlaybackProgressDTO | null>;
  saveLessonPosition?(
    enrollmentId: string,
    lessonId: string,
    positionSeconds: number
  ): Promise<LessonPlaybackProgressDTO>;
  countCourseProgress(
    enrollmentId: string,
    courseId: string
  ): Promise<{ totalLessons: number; completedLessons: number }>;
  updateEnrollmentProgress(
    enrollmentId: string,
    progressPercent: number,
    status: EnrollmentStatus,
    completedAt: string | null
  ): Promise<EnrollmentDTO>;
}

export class SupabaseEnrollmentsRepository implements EnrollmentsRepository {
  async getCourseGateInfo(courseId: string) {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("courses")
      .select("id, status, price_paise, requires_verified_student")
      .eq("id", courseId)
      .maybeSingle();

    if (!data) return null;
    return {
      id: data.id as string,
      status: data.status as string,
      pricePaise: Number(data.price_paise),
      requiresVerifiedStudent: Boolean(data.requires_verified_student),
    };
  }

  async getStudentVerificationStatus(userId: string): Promise<string | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("student_profiles")
      .select("verification_status")
      .eq("user_id", userId)
      .maybeSingle();

    return (data?.verification_status as string | undefined) ?? null;
  }

  async getEnrollment(
    studentId: string,
    courseId: string
  ): Promise<EnrollmentDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("enrollments")
      .select("*")
      .eq("student_id", studentId)
      .eq("course_id", courseId)
      .maybeSingle();

    return data ? mapEnrollmentRow(data as Record<string, unknown>) : null;
  }

  async createEnrollment(
    studentId: string,
    courseId: string
  ): Promise<EnrollmentDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("enrollments")
      .insert({
        student_id: studentId,
        course_id: courseId,
        status: "active",
        progress_percent: 0,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create enrollment: ${error?.message ?? "unknown"}`);
    }

    return mapEnrollmentRow(data as Record<string, unknown>);
  }

  async listStudentEnrollments(
    studentId: string
  ): Promise<EnrollmentWithCourseDTO[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("enrollments")
      .select("*, courses(title, slug, level)")
      .eq("student_id", studentId)
      .order("enrolled_at", { ascending: false });

    if (error) {
      throw new Error(`Failed to list enrollments: ${error.message}`);
    }

    return (data ?? []).map((row) => {
      const base = mapEnrollmentRow(row as Record<string, unknown>);
      const course = (row as Record<string, unknown>).courses as
        | { title: string; slug: string; level: string }
        | null;
      return {
        ...base,
        courseTitle: course?.title ?? "Course",
        courseSlug: course?.slug ?? "",
        courseLevel: course?.level ?? "beginner",
      };
    });
  }

  async isLessonInCourse(courseId: string, lessonId: string): Promise<boolean> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("lessons")
      .select("id, course_modules!inner(course_id)")
      .eq("id", lessonId)
      .eq("course_modules.course_id", courseId)
      .maybeSingle();

    return Boolean(data);
  }

  async markLessonCompleted(enrollmentId: string, lessonId: string): Promise<void> {
    const admin = getSupabaseAdminClient();
    const { error } = await admin
      .from("lesson_progress")
      .upsert(
        {
          enrollment_id: enrollmentId,
          lesson_id: lessonId,
          is_completed: true,
          completed_at: new Date().toISOString(),
        },
        { onConflict: "enrollment_id,lesson_id" }
      );

    if (error) {
      throw new Error(`Failed to mark lesson complete: ${error.message}`);
    }
  }

  async getLessonProgress(
    enrollmentId: string,
    lessonId: string
  ): Promise<LessonPlaybackProgressDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("lesson_progress")
      .select("enrollment_id, lesson_id, last_position_seconds, is_completed, completed_at, updated_at")
      .eq("enrollment_id", enrollmentId)
      .eq("lesson_id", lessonId)
      .maybeSingle();

    if (error || !data) return null;
    return {
      enrollmentId: data.enrollment_id as string,
      lessonId: data.lesson_id as string,
      lastPositionSeconds: Number(data.last_position_seconds ?? 0),
      isCompleted: Boolean(data.is_completed),
      completedAt: (data.completed_at as string | null) ?? null,
      updatedAt: data.updated_at as string,
    };
  }

  async saveLessonPosition(
    enrollmentId: string,
    lessonId: string,
    positionSeconds: number
  ): Promise<LessonPlaybackProgressDTO> {
    const admin = getSupabaseAdminClient();
    const nowIso = new Date().toISOString();
    const rounded = Math.max(0, Math.round(positionSeconds * 100) / 100);

    // First try updating existing row so is_completed and completed_at are never reset.
    const { data: updated, error: updErr } = await admin
      .from("lesson_progress")
      .update({
        last_position_seconds: rounded,
        updated_at: nowIso,
      })
      .eq("enrollment_id", enrollmentId)
      .eq("lesson_id", lessonId)
      .select("enrollment_id, lesson_id, last_position_seconds, is_completed, completed_at, updated_at")
      .maybeSingle();

    if (updErr) {
      throw new Error(`Failed to update lesson position: ${updErr.message}`);
    }
    if (updated) {
      return {
        enrollmentId: updated.enrollment_id as string,
        lessonId: updated.lesson_id as string,
        lastPositionSeconds: Number(updated.last_position_seconds ?? 0),
        isCompleted: Boolean(updated.is_completed),
        completedAt: (updated.completed_at as string | null) ?? null,
        updatedAt: updated.updated_at as string,
      };
    }

    const { data: inserted, error: insErr } = await admin
      .from("lesson_progress")
      .insert({
        enrollment_id: enrollmentId,
        lesson_id: lessonId,
        is_completed: false,
        completed_at: null,
        last_position_seconds: rounded,
        updated_at: nowIso,
      })
      .select("enrollment_id, lesson_id, last_position_seconds, is_completed, completed_at, updated_at")
      .single();

    if (insErr || !inserted) {
      throw new Error(`Failed to save lesson position: ${insErr?.message ?? "unknown"}`);
    }
    return {
      enrollmentId: inserted.enrollment_id as string,
      lessonId: inserted.lesson_id as string,
      lastPositionSeconds: Number(inserted.last_position_seconds ?? 0),
      isCompleted: Boolean(inserted.is_completed),
      completedAt: (inserted.completed_at as string | null) ?? null,
      updatedAt: inserted.updated_at as string,
    };
  }

  async countCourseProgress(enrollmentId: string, courseId: string) {
    const admin = getSupabaseAdminClient();
    const { data: modules } = await admin
      .from("course_modules")
      .select("id")
      .eq("course_id", courseId);

    const moduleIds = (modules ?? []).map((m) => m.id as string);
    if (moduleIds.length === 0) {
      return { totalLessons: 0, completedLessons: 0 };
    }

    const { count: totalCount } = await admin
      .from("lessons")
      .select("id", { count: "exact", head: true })
      .in("module_id", moduleIds);

    const { count: completedCount } = await admin
      .from("lesson_progress")
      .select("id", { count: "exact", head: true })
      .eq("enrollment_id", enrollmentId)
      .eq("is_completed", true);

    return {
      totalLessons: totalCount ?? 0,
      completedLessons: completedCount ?? 0,
    };
  }

  async updateEnrollmentProgress(
    enrollmentId: string,
    progressPercent: number,
    status: EnrollmentStatus,
    completedAt: string | null
  ): Promise<EnrollmentDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("enrollments")
      .update({
        progress_percent: progressPercent,
        status,
        completed_at: completedAt,
      })
      .eq("id", enrollmentId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to update enrollment progress: ${error?.message ?? "unknown"}`);
    }

    return mapEnrollmentRow(data as Record<string, unknown>);
  }
}

export const defaultEnrollmentsRepository = new SupabaseEnrollmentsRepository();
