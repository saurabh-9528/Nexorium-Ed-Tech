import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  CourseDTO,
  CourseLevel,
  CourseModuleDTO,
  CourseStatus,
  LessonContentType,
  LessonDTO,
} from "@/modules/courses/types/courses.types";
import type {
  CreateCourseInput,
  CreateLessonInput,
  CreateModuleInput,
  ListCoursesQuery,
  UpdateCourseInput,
} from "@/modules/courses/schemas/courses.schema";

function mapCourseRow(row: Record<string, unknown>): CourseDTO {
  return {
    id: row.id as string,
    title: row.title as string,
    slug: row.slug as string,
    subtitle: (row.subtitle as string | null) ?? null,
    description: row.description as string,
    level: row.level as CourseLevel,
    pricePaise: Number(row.price_paise),
    requiresVerifiedStudent: Boolean(row.requires_verified_student),
    status: row.status as CourseStatus,
    instructorId: row.instructor_id as string,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export interface RawLessonRow {
  id: string;
  moduleId: string;
  title: string;
  contentType: LessonContentType;
  markdownContent: string | null;
  muxPlaybackId: string | null;
  isFreePreview: boolean;
  durationSeconds: number;
  sortOrder: number;
}

export interface CoursesRepository {
  listPublished(
    filters: ListCoursesQuery
  ): Promise<{ items: CourseDTO[]; total: number }>;
  listByInstructor(instructorId: string): Promise<CourseDTO[]>;
  getById(courseId: string): Promise<CourseDTO | null>;
  getBySlug(slug: string): Promise<CourseDTO | null>;
  getSyllabus(
    courseId: string
  ): Promise<{ modules: Omit<CourseModuleDTO, "lessons">[]; lessons: RawLessonRow[] }>;
  hasActiveEnrollment(courseId: string, studentId: string): Promise<boolean>;
  createCourse(instructorId: string, input: CreateCourseInput): Promise<CourseDTO>;
  updateCourse(courseId: string, input: UpdateCourseInput): Promise<CourseDTO>;
  addModule(courseId: string, input: CreateModuleInput): Promise<Omit<CourseModuleDTO, "lessons">>;
  getModuleById(moduleId: string): Promise<{ id: string; courseId: string } | null>;
  addLesson(moduleId: string, input: CreateLessonInput): Promise<RawLessonRow>;
}

export class SupabaseCoursesRepository implements CoursesRepository {
  async listPublished(
    filters: ListCoursesQuery
  ): Promise<{ items: CourseDTO[]; total: number }> {
    const admin = getSupabaseAdminClient();
    const from = (filters.page - 1) * filters.limit;
    const to = from + filters.limit - 1;

    let query = admin
      .from("courses")
      .select("*", { count: "exact" })
      .eq("status", "published");

    if (filters.level) {
      query = query.eq("level", filters.level);
    }
    if (filters.q) {
      query = query.ilike("title", `%${filters.q}%`);
    }

    const { data, count, error } = await query
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) {
      throw new Error(`Failed to list courses: ${error.message}`);
    }

    return {
      items: (data ?? []).map((r) => mapCourseRow(r as Record<string, unknown>)),
      total: count ?? 0,
    };
  }

  async listByInstructor(instructorId: string): Promise<CourseDTO[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("courses")
      .select("*")
      .eq("instructor_id", instructorId)
      .order("created_at", { ascending: false });

    if (error) {
      throw new Error(`Failed to list instructor courses: ${error.message}`);
    }
    return (data ?? []).map((r) => mapCourseRow(r as Record<string, unknown>));
  }

  async getById(courseId: string): Promise<CourseDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("courses")
      .select("*")
      .eq("id", courseId)
      .maybeSingle();

    if (error || !data) return null;
    return mapCourseRow(data as Record<string, unknown>);
  }

  async getBySlug(slug: string): Promise<CourseDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("courses")
      .select("*")
      .eq("slug", slug)
      .maybeSingle();

    if (error || !data) return null;
    return mapCourseRow(data as Record<string, unknown>);
  }

  async getSyllabus(courseId: string) {
    const admin = getSupabaseAdminClient();
    const { data: mods, error: modErr } = await admin
      .from("course_modules")
      .select("id, course_id, title, sort_order")
      .eq("course_id", courseId)
      .order("sort_order", { ascending: true });

    if (modErr) {
      throw new Error(`Failed to load modules: ${modErr.message}`);
    }

    const moduleIds = (mods ?? []).map((m) => m.id as string);
    let lessons: RawLessonRow[] = [];
    if (moduleIds.length > 0) {
      const { data: lessonRows, error: lessonErr } = await admin
        .from("lessons")
        .select("*")
        .in("module_id", moduleIds)
        .order("sort_order", { ascending: true });

      if (lessonErr) {
        throw new Error(`Failed to load lessons: ${lessonErr.message}`);
      }

      lessons = (lessonRows ?? []).map((l) => ({
        id: l.id as string,
        moduleId: l.module_id as string,
        title: l.title as string,
        contentType: l.content_type as LessonContentType,
        markdownContent: (l.markdown_content as string | null) ?? null,
        muxPlaybackId: (l.mux_playback_id as string | null) ?? null,
        isFreePreview: Boolean(l.is_free_preview),
        durationSeconds: Number(l.duration_seconds ?? 0),
        sortOrder: Number(l.sort_order),
      }));
    }

    return {
      modules: (mods ?? []).map((m) => ({
        id: m.id as string,
        courseId: m.course_id as string,
        title: m.title as string,
        sortOrder: Number(m.sort_order),
      })),
      lessons,
    };
  }

  async hasActiveEnrollment(courseId: string, studentId: string): Promise<boolean> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("enrollments")
      .select("id")
      .eq("course_id", courseId)
      .eq("student_id", studentId)
      .in("status", ["active", "completed"])
      .maybeSingle();

    return Boolean(data);
  }

  async createCourse(
    instructorId: string,
    input: CreateCourseInput
  ): Promise<CourseDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("courses")
      .insert({
        title: input.title,
        slug: input.slug,
        subtitle: input.subtitle ?? null,
        description: input.description,
        level: input.level,
        price_paise: input.pricePaise,
        requires_verified_student: input.requiresVerifiedStudent,
        status: input.status,
        instructor_id: instructorId,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create course: ${error?.message ?? "unknown"}`);
    }

    return mapCourseRow(data as Record<string, unknown>);
  }

  async updateCourse(
    courseId: string,
    input: UpdateCourseInput
  ): Promise<CourseDTO> {
    const admin = getSupabaseAdminClient();
    const payload: Record<string, unknown> = {};
    if (input.title !== undefined) payload.title = input.title;
    if (input.subtitle !== undefined) payload.subtitle = input.subtitle;
    if (input.description !== undefined) payload.description = input.description;
    if (input.level !== undefined) payload.level = input.level;
    if (input.pricePaise !== undefined) payload.price_paise = input.pricePaise;
    if (input.requiresVerifiedStudent !== undefined) {
      payload.requires_verified_student = input.requiresVerifiedStudent;
    }
    if (input.status !== undefined) payload.status = input.status;

    const { data, error } = await admin
      .from("courses")
      .update(payload)
      .eq("id", courseId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to update course: ${error?.message ?? "unknown"}`);
    }

    return mapCourseRow(data as Record<string, unknown>);
  }

  async addModule(courseId: string, input: CreateModuleInput) {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("course_modules")
      .insert({
        course_id: courseId,
        title: input.title,
        sort_order: input.sortOrder,
      })
      .select("id, course_id, title, sort_order")
      .single();

    if (error || !data) {
      throw new Error(`Failed to add module: ${error?.message ?? "unknown"}`);
    }

    return {
      id: data.id as string,
      courseId: data.course_id as string,
      title: data.title as string,
      sortOrder: Number(data.sort_order),
    };
  }

  async getModuleById(moduleId: string) {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("course_modules")
      .select("id, course_id")
      .eq("id", moduleId)
      .maybeSingle();

    if (!data) return null;
    return { id: data.id as string, courseId: data.course_id as string };
  }

  async addLesson(moduleId: string, input: CreateLessonInput): Promise<RawLessonRow> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("lessons")
      .insert({
        module_id: moduleId,
        title: input.title,
        content_type: input.contentType,
        markdown_content: input.markdownContent ?? null,
        mux_playback_id: input.muxPlaybackId ?? null,
        is_free_preview: input.isFreePreview,
        duration_seconds: input.durationSeconds,
        sort_order: input.sortOrder,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to add lesson: ${error?.message ?? "unknown"}`);
    }

    return {
      id: data.id as string,
      moduleId: data.module_id as string,
      title: data.title as string,
      contentType: data.content_type as LessonContentType,
      markdownContent: (data.markdown_content as string | null) ?? null,
      muxPlaybackId: (data.mux_playback_id as string | null) ?? null,
      isFreePreview: Boolean(data.is_free_preview),
      durationSeconds: Number(data.duration_seconds ?? 0),
      sortOrder: Number(data.sort_order),
    };
  }
}

export const defaultCoursesRepository = new SupabaseCoursesRepository();
export type { LessonDTO };
