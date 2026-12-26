import { describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  getLessonPlaybackProgress,
  saveLessonPlaybackPosition,
} from "@/modules/enrollments/services/enrollments.service";
import type { EnrollmentsRepository } from "@/modules/enrollments/repositories/enrollments.repository";
import type { LessonPlaybackProgressDTO } from "@/modules/enrollments/types/enrollments.types";

const TEST_DATABASE_URL = process.env.NEXORIUM_TEST_DATABASE_URL?.trim();
const PSQL_PATH = process.env.NEXORIUM_PSQL_PATH?.trim() || "psql";
const PSQL_ARGS = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"];

function sqlString(value: string | null | undefined): string {
  if (value === null || value === undefined) return "NULL";
  return `'${value.replace(/'/g, "''")}'`;
}

function runPsql(sql: string) {
  return spawnSync(PSQL_PATH, [...PSQL_ARGS, TEST_DATABASE_URL!], {
    input: sql,
    encoding: "utf8",
  });
}

function execSql(sql: string): string {
  const res = runPsql(sql);
  if (res.status !== 0) {
    throw new Error(`psql failed (${res.status}): ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}

function makePgEnrollmentsRepo(): EnrollmentsRepository {
  return {
    getCourseGateInfo: async () => null,
    getStudentVerificationStatus: async () => null,
    getEnrollment: async (studentId, courseId) => {
      const out = execSql(
        `SELECT row_to_json(t)::text FROM (SELECT * FROM public.enrollments WHERE student_id = ${sqlString(studentId)} AND course_id = ${sqlString(courseId)}) t;`
      );
      if (!out) return null;
      const r = JSON.parse(out) as Record<string, unknown>;
      return {
        id: r.id as string,
        studentId: r.student_id as string,
        courseId: r.course_id as string,
        status: r.status as "active" | "completed" | "revoked",
        progressPercent: Number(r.progress_percent ?? 0),
        enrolledAt: r.enrolled_at as string,
        completedAt: (r.completed_at as string | null) ?? null,
      };
    },
    createEnrollment: async () => {
      throw new Error("not used");
    },
    listStudentEnrollments: async () => [],
    isLessonInCourse: async (courseId, lessonId) => {
      const out = execSql(
        `SELECT EXISTS(SELECT 1 FROM public.lessons l JOIN public.course_modules cm ON cm.id = l.module_id WHERE cm.course_id = ${sqlString(courseId)} AND l.id = ${sqlString(lessonId)});`
      );
      return out === "t" || out === "true";
    },
    markLessonCompleted: async () => {},
    countCourseProgress: async () => ({ totalLessons: 0, completedLessons: 0 }),
    updateEnrollmentProgress: async () => {
      throw new Error("not used");
    },
    getLessonProgress: async (enrollmentId, lessonId) => {
      const out = execSql(
        `SELECT json_build_object(
          'enrollmentId', enrollment_id,
          'lessonId', lesson_id,
          'lastPositionSeconds', last_position_seconds::float,
          'isCompleted', is_completed,
          'completedAt', completed_at,
          'updatedAt', updated_at
        )::text FROM public.lesson_progress WHERE enrollment_id = ${sqlString(enrollmentId)} AND lesson_id = ${sqlString(lessonId)};`
      );
      return out ? (JSON.parse(out) as LessonPlaybackProgressDTO) : null;
    },
    saveLessonPosition: async (enrollmentId, lessonId, positionSeconds) => {
      const rounded = Math.max(0, Math.round(positionSeconds * 100) / 100);
      const out = execSql(`
        INSERT INTO public.lesson_progress (enrollment_id, lesson_id, is_completed, completed_at, last_position_seconds)
        VALUES (${sqlString(enrollmentId)}, ${sqlString(lessonId)}, false, NULL, ${rounded})
        ON CONFLICT (enrollment_id, lesson_id) DO UPDATE
          SET last_position_seconds = EXCLUDED.last_position_seconds,
              updated_at = now()
        RETURNING json_build_object(
          'enrollmentId', enrollment_id,
          'lessonId', lesson_id,
          'lastPositionSeconds', last_position_seconds::float,
          'isCompleted', is_completed,
          'completedAt', completed_at,
          'updatedAt', updated_at
        )::text;
      `);
      return JSON.parse(out) as LessonPlaybackProgressDTO;
    },
  };
}

describe.skipIf(!TEST_DATABASE_URL)("BUG-022 / P2-T05-F1 durable lesson_progress real PostgreSQL", () => {
  it("persists cross-device resume position, rejects negative values, and never resets completed lessons", async () => {
    const instructorId = randomUUID();
    const studentId = randomUUID();
    const courseId = randomUUID();
    const moduleId = randomUUID();
    const lessonId = randomUUID();
    const completedLessonId = randomUUID();

    execSql(`
      INSERT INTO auth.users (id, email) VALUES
        (${sqlString(instructorId)}, ${sqlString(`inst_${instructorId.slice(0, 8)}@test.nexorium.in`)}),
        (${sqlString(studentId)}, ${sqlString(`stu_${studentId.slice(0, 8)}@test.nexorium.in`)});
      INSERT INTO public.courses (id, title, slug, description, instructor_id, price_paise, status, requires_verified_student)
      VALUES (${sqlString(courseId)}, 'PG Progress Course', ${sqlString(`pg-prog-${courseId.slice(0, 8)}`)}, 'desc', ${sqlString(instructorId)}, 0, 'published', false);
      INSERT INTO public.course_modules (id, course_id, title, sort_order)
      VALUES (${sqlString(moduleId)}, ${sqlString(courseId)}, 'Module 1', 1);
      INSERT INTO public.lessons (id, module_id, title, content_type, mux_playback_id, is_free_preview, duration_seconds, sort_order) VALUES
        (${sqlString(lessonId)}, ${sqlString(moduleId)}, 'Video 1', 'video', 'play-1', false, 600, 1),
        (${sqlString(completedLessonId)}, ${sqlString(moduleId)}, 'Video 2', 'video', 'play-2', false, 300, 2);
      INSERT INTO public.enrollments (student_id, course_id, status, progress_percent)
      VALUES (${sqlString(studentId)}, ${sqlString(courseId)}, 'active', 50);
      INSERT INTO public.lesson_progress (enrollment_id, lesson_id, is_completed, completed_at, last_position_seconds)
      SELECT id, ${sqlString(completedLessonId)}, true, '2026-12-20T10:00:00Z'::timestamptz, 250
      FROM public.enrollments WHERE student_id = ${sqlString(studentId)} AND course_id = ${sqlString(courseId)};
    `);

    const deps = { repo: makePgEnrollmentsRepo(), audit: vi.fn() };

    // Save position on incomplete lesson -> does NOT auto-complete
    const saved = await saveLessonPlaybackPosition(studentId, courseId, lessonId, 142.75, deps);
    expect(saved.lastPositionSeconds).toBe(142.75);
    expect(saved.isCompleted).toBe(false);
    expect(saved.completedAt).toBeNull();

    // Cross-session / cross-device retrieval
    const retrieved = await getLessonPlaybackProgress(studentId, courseId, lessonId, deps);
    expect(retrieved.lastPositionSeconds).toBe(142.75);

    // Updating position on an already-completed lesson preserves is_completed & completed_at
    const updatedCompleted = await saveLessonPlaybackPosition(
      studentId,
      courseId,
      completedLessonId,
      45.5,
      deps
    );
    expect(updatedCompleted.lastPositionSeconds).toBe(45.5);
    expect(updatedCompleted.isCompleted).toBe(true);
    expect(updatedCompleted.completedAt).not.toBeNull();

    // Service rejects negative and NaN values
    await expect(
      saveLessonPlaybackPosition(studentId, courseId, lessonId, -5, deps)
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      saveLessonPlaybackPosition(studentId, courseId, lessonId, Number.NaN, deps)
    ).rejects.toMatchObject({ statusCode: 400 });

    // DB CHECK constraint also rejects negative position directly
    const negSql = runPsql(`
      UPDATE public.lesson_progress SET last_position_seconds = -1 WHERE lesson_id = ${sqlString(lessonId)};
    `);
    expect(negSql.status).not.toBe(0);
  });
});
