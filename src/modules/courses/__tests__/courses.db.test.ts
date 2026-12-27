import { describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  addCourseLesson,
  addCourseModule,
  getCourseDetailBySlug,
  updateCourse,
} from "@/modules/courses/services/courses.service";
import type { CoursesRepository } from "@/modules/courses/repositories/courses.repository";
import type { CourseDTO, LessonContentType } from "@/modules/courses/types/courses.types";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";
import { MuxVideoStreamingProvider } from "@/shared/lib/video/mux.adapter";

const TEST_DATABASE_URL = process.env.NEXORIUM_TEST_DATABASE_URL?.trim();
const PSQL_PATH = process.env.NEXORIUM_PSQL_PATH?.trim() || "psql";
const PSQL_ARGS = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"];
const meta: RequestMeta = { ipAddress: "127.0.0.1", userAgent: "vitest-pg" };

function sqlString(value: string | null | undefined): string {
  if (value === null || value === undefined) return "NULL";
  return `'${value.replace(/'/g, "''")}'`;
}

function execSql(sql: string): string {
  const res = spawnSync(PSQL_PATH, [...PSQL_ARGS, TEST_DATABASE_URL!], {
    input: sql,
    encoding: "utf8",
  });
  if (res.status !== 0) {
    throw new Error(`psql failed (${res.status}): ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

function mapCourse(raw: string): CourseDTO | null {
  if (!raw) return null;
  const r = JSON.parse(raw) as Record<string, unknown>;
  return {
    id: r.id as string,
    title: r.title as string,
    slug: r.slug as string,
    subtitle: (r.subtitle as string | null) ?? null,
    description: r.description as string,
    level: r.level as CourseDTO["level"],
    pricePaise: Number(r.price_paise),
    requiresVerifiedStudent: Boolean(r.requires_verified_student),
    status: r.status as CourseDTO["status"],
    instructorId: r.instructor_id as string,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

function makeActor(id: string, role: "instructor" | "student"): AuthenticatedContext {
  return {
    userId: id,
    email: `${id}@test.nexorium.in`,
    profile: {
      id,
      email: `${id}@test.nexorium.in`,
      fullName: `DB ${role}`,
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: `r-${id}`, userId: id, role, collegeId: null }],
    activeRoles: [role],
    partnerCollegeId: null,
  };
}

function makePgCoursesRepository(): CoursesRepository {
  return {
    listPublished: async () => ({ items: [], total: 0 }),
    listByInstructor: async (instructorId) => {
      const out = execSql(
        `SELECT coalesce(json_agg(t ORDER BY t.created_at DESC), '[]'::json)::text FROM (SELECT * FROM public.courses WHERE instructor_id = ${sqlString(instructorId)}) t;`
      );
      return (JSON.parse(out) as Record<string, unknown>[]).map((r) =>
        mapCourse(JSON.stringify(r))!
      );
    },
    getById: async (courseId) =>
      mapCourse(
        execSql(
          `SELECT row_to_json(t)::text FROM (SELECT * FROM public.courses WHERE id = ${sqlString(courseId)}) t;`
        )
      ),
    getBySlug: async (slug) =>
      mapCourse(
        execSql(
          `SELECT row_to_json(t)::text FROM (SELECT * FROM public.courses WHERE slug = ${sqlString(slug)}) t;`
        )
      ),
    getSyllabus: async (courseId) => {
      const modsOut = execSql(
        `SELECT coalesce(json_agg(t ORDER BY t.sort_order ASC), '[]'::json)::text FROM (SELECT id, course_id, title, sort_order FROM public.course_modules WHERE course_id = ${sqlString(courseId)}) t;`
      );
      const mods = (JSON.parse(modsOut) as Record<string, unknown>[]).map((m) => ({
        id: m.id as string,
        courseId: m.course_id as string,
        title: m.title as string,
        sortOrder: Number(m.sort_order),
      }));
      const lessonsOut = execSql(
        `SELECT coalesce(json_agg(t ORDER BY t.sort_order ASC), '[]'::json)::text FROM (SELECT l.* FROM public.lessons l JOIN public.course_modules cm ON cm.id = l.module_id WHERE cm.course_id = ${sqlString(courseId)}) t;`
      );
      const lessons = (JSON.parse(lessonsOut) as Record<string, unknown>[]).map((l) => ({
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
      return { modules: mods, lessons };
    },
    hasActiveEnrollment: async (courseId, studentId) => {
      const out = execSql(
        `SELECT EXISTS(SELECT 1 FROM public.enrollments WHERE course_id = ${sqlString(courseId)} AND student_id = ${sqlString(studentId)} AND status IN ('active','completed'));`
      );
      return out === "t" || out === "true";
    },
    createCourse: async () => {
      throw new Error("not used");
    },
    updateCourse: async (courseId, input) => {
      const sets: string[] = [];
      if (input.status !== undefined) sets.push(`status = ${sqlString(input.status)}`);
      if (input.title !== undefined) sets.push(`title = ${sqlString(input.title)}`);
      const out = execSql(`
        UPDATE public.courses SET ${sets.join(", ")} WHERE id = ${sqlString(courseId)}
        RETURNING row_to_json(courses)::text;
      `);
      return mapCourse(out)!;
    },
    addModule: async (courseId, input) => {
      const out = execSql(`
        INSERT INTO public.course_modules (course_id, title, sort_order)
        VALUES (${sqlString(courseId)}, ${sqlString(input.title)}, ${input.sortOrder})
        RETURNING json_build_object('id', id, 'courseId', course_id, 'title', title, 'sortOrder', sort_order)::text;
      `);
      return JSON.parse(out) as { id: string; courseId: string; title: string; sortOrder: number };
    },
    getModuleById: async (moduleId) => {
      const out = execSql(
        `SELECT json_build_object('id', id, 'courseId', course_id)::text FROM public.course_modules WHERE id = ${sqlString(moduleId)};`
      );
      return out ? (JSON.parse(out) as { id: string; courseId: string }) : null;
    },
    addLesson: async (moduleId, input) => {
      const out = execSql(`
        INSERT INTO public.lessons (module_id, title, content_type, markdown_content, mux_playback_id, is_free_preview, duration_seconds, sort_order)
        VALUES (${sqlString(moduleId)}, ${sqlString(input.title)}, ${sqlString(input.contentType)}, ${sqlString(input.markdownContent ?? null)}, ${sqlString(input.muxPlaybackId ?? null)}, ${input.isFreePreview ? "true" : "false"}, ${input.durationSeconds}, ${input.sortOrder})
        RETURNING json_build_object(
          'id', id, 'moduleId', module_id, 'title', title,
          'contentType', content_type, 'markdownContent', markdown_content,
          'muxPlaybackId', mux_playback_id, 'isFreePreview', is_free_preview,
          'durationSeconds', duration_seconds, 'sortOrder', sort_order
        )::text;
      `);
      return JSON.parse(out);
    },
  };
}

describe.skipIf(!TEST_DATABASE_URL)("BUG-024 course authoring real PostgreSQL integration", () => {
  it("persists ordered modules & lessons, supports publication, and preserves enrollment progress", async () => {
    const instructorId = randomUUID();
    const studentId = randomUUID();
    const courseId = randomUUID();
    const slug = `pg-course-${courseId.slice(0, 8)}`;

    execSql(`
      INSERT INTO auth.users (id, email) VALUES
        (${sqlString(instructorId)}, ${sqlString(`inst_${instructorId.slice(0, 8)}@test.nexorium.in`)}),
        (${sqlString(studentId)}, ${sqlString(`stu_${studentId.slice(0, 8)}@test.nexorium.in`)});
      INSERT INTO public.courses (id, title, slug, description, instructor_id, price_paise, status, requires_verified_student)
      VALUES (${sqlString(courseId)}, 'PG Authoring Course', ${sqlString(slug)}, 'Synthetic authoring test', ${sqlString(instructorId)}, 0, 'draft', false);
      INSERT INTO public.enrollments (student_id, course_id, status, progress_percent)
      VALUES (${sqlString(studentId)}, ${sqlString(courseId)}, 'active', 50);
    `);

    const deps = {
      repo: makePgCoursesRepository(),
      videoProvider: new MuxVideoStreamingProvider(),
      audit: vi.fn(),
    };
    const inst = makeActor(instructorId, "instructor");
    const student = makeActor(studentId, "student");

    // Draft hidden from student
    await expect(getCourseDetailBySlug(slug, student, deps)).rejects.toMatchObject({
      statusCode: 404,
    });

    // Add two modules (inserted out of order to confirm deterministic sort_order retrieval)
    const mod2 = await addCourseModule(inst, courseId, { title: "Module Two", sortOrder: 2 }, deps);
    const mod1 = await addCourseModule(inst, courseId, { title: "Module One", sortOrder: 1 }, deps);

    // Add lessons
    const les1 = await addCourseLesson(
      inst,
      courseId,
      mod1.id,
      {
        title: "Protected Video Lesson",
        contentType: "video",
        muxPlaybackId: "mux-play-001",
        isFreePreview: false,
        durationSeconds: 420,
        sortOrder: 1,
      },
      deps
    );
    await addCourseLesson(
      inst,
      courseId,
      mod2.id,
      {
        title: "Reading Notes",
        contentType: "article",
        markdownContent: "# Summary\nPostgreSQL persisted.",
        isFreePreview: true,
        durationSeconds: 120,
        sortOrder: 1,
      },
      deps
    );

    // Record student progress on lesson 1
    execSql(`
      INSERT INTO public.lesson_progress (enrollment_id, lesson_id, is_completed, completed_at)
      SELECT e.id, ${sqlString(les1.id)}, true, now()
      FROM public.enrollments e WHERE e.course_id = ${sqlString(courseId)} AND e.student_id = ${sqlString(studentId)};
    `);

    // Add another lesson later and publish course
    await addCourseLesson(
      inst,
      courseId,
      mod1.id,
      {
        title: "Follow-up Resource",
        contentType: "resource",
        markdownContent: "https://example.com/guide",
        isFreePreview: false,
        durationSeconds: 60,
        sortOrder: 2,
      },
      deps
    );
    await updateCourse(inst, courseId, { status: "published" }, meta, deps);

    // Student sees deterministically ordered curriculum
    const detail = await getCourseDetailBySlug(slug, student, deps);
    expect(detail.modules.map((m) => m.title)).toEqual(["Module One", "Module Two"]);
    expect(detail.modules[0]?.lessons.map((l) => l.title)).toEqual([
      "Protected Video Lesson",
      "Follow-up Resource",
    ]);
    expect(detail.modules[0]?.lessons[0]?.isLocked).toBe(false);
    expect(detail.modules[0]?.lessons[0]?.playbackUrl).toBeNull(); // never inlined

    // Existing enrollment progress remains intact
    const progressRows = execSql(`
      SELECT count(*)::text FROM public.lesson_progress lp
      JOIN public.enrollments e ON e.id = lp.enrollment_id
      WHERE e.course_id = ${sqlString(courseId)} AND e.student_id = ${sqlString(studentId)} AND lp.is_completed = true;
    `);
    expect(progressRows).toBe("1");
  }, 20_000);
});
