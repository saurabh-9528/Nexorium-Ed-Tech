import { describe, expect, it, vi } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  areSubmissionTimestampsEqual,
  getMyAssignmentSubmission,
  gradeSubmission,
  submitAssignment,
} from "@/modules/assessments/services/assessments.service";
import type { AssessmentsRepository } from "@/modules/assessments/repositories/assessments.repository";
import type { AssignmentDTO, SubmissionDTO } from "@/modules/assessments/types/assessments.types";
import type { AuthenticatedContext, RequestMeta } from "@/modules/auth/types/auth.types";

const TEST_DATABASE_URL = process.env.NEXORIUM_TEST_DATABASE_URL?.trim();
const PSQL_PATH = process.env.NEXORIUM_PSQL_PATH?.trim() || "psql";
const PSQL_ARGS = ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"];

const meta: RequestMeta = { ipAddress: "127.0.0.1", userAgent: "vitest-pg" };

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

function runPsqlAsync(sql: string): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(PSQL_PATH, [...PSQL_ARGS, TEST_DATABASE_URL!], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (status) =>
      resolve({ status, stdout: stdout.trim(), stderr: stderr.trim() })
    );
    child.stdin.write(sql);
    child.stdin.end();
  });
}

function makeActor(id: string, role: "student" | "instructor"): AuthenticatedContext {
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

function mapSubmissionJson(raw: string): SubmissionDTO | null {
  if (!raw) return null;
  const r = JSON.parse(raw) as Record<string, unknown>;
  return {
    id: r.id as string,
    assignmentId: r.assignment_id as string,
    studentId: r.student_id as string,
    submissionText: (r.submission_text as string | null) ?? null,
    fileStoragePath: (r.file_storage_path as string | null) ?? null,
    status: r.status as SubmissionDTO["status"],
    score: r.score !== null && r.score !== undefined ? Number(r.score) : null,
    feedback: (r.feedback as string | null) ?? null,
    gradedBy: (r.graded_by as string | null) ?? null,
    submittedAt: r.submitted_at as string,
    gradedAt: (r.graded_at as string | null) ?? null,
  };
}

/**
 * PostgreSQL-backed AssessmentsRepository mirroring SupabaseAssessmentsRepository's
 * exact atomic conditional UPDATE / INSERT predicates for P2-T03-C1 verification.
 */
function makePgRepository(): AssessmentsRepository {
  return {
    getCourseOwnershipInfo: async (courseId) => {
      const out = execSql(
        `SELECT row_to_json(t)::text FROM (SELECT id, instructor_id FROM public.courses WHERE id = ${sqlString(courseId)}) t;`
      );
      if (!out) return null;
      const r = JSON.parse(out) as { id: string; instructor_id: string };
      return { id: r.id, instructorId: r.instructor_id };
    },
    isStudentEnrolled: async (courseId, studentId) => {
      const out = execSql(
        `SELECT EXISTS(SELECT 1 FROM public.enrollments WHERE course_id = ${sqlString(courseId)} AND student_id = ${sqlString(studentId)} AND status IN ('active','completed'));`
      );
      return out === "t" || out === "true";
    },
    createAssignment: async () => {
      throw new Error("not used");
    },
    listCourseAssignments: async () => {
      throw new Error("not used");
    },
    getAssignmentById: async (assignmentId) => {
      const out = execSql(
        `SELECT row_to_json(t)::text FROM (SELECT * FROM public.assignments WHERE id = ${sqlString(assignmentId)}) t;`
      );
      if (!out) return null;
      const r = JSON.parse(out) as Record<string, unknown>;
      return {
        id: r.id as string,
        courseId: r.course_id as string,
        moduleId: (r.module_id as string | null) ?? null,
        title: r.title as string,
        instructions: r.instructions as string,
        dueAt: (r.due_at as string | null) ?? null,
        maxScore: Number(r.max_score),
        allowFileUpload: Boolean(r.allow_file_upload),
        createdBy: r.created_by as string,
        createdAt: r.created_at as string,
        updatedAt: r.updated_at as string,
      } satisfies AssignmentDTO;
    },
    getSubmission: async (assignmentId, studentId) => {
      const out = execSql(
        `SELECT row_to_json(t)::text FROM (SELECT * FROM public.submissions WHERE assignment_id = ${sqlString(assignmentId)} AND student_id = ${sqlString(studentId)}) t;`
      );
      return mapSubmissionJson(out);
    },
    getSubmissionById: async (submissionId) => {
      const out = execSql(
        `SELECT row_to_json(t)::text FROM (SELECT * FROM public.submissions WHERE id = ${sqlString(submissionId)}) t;`
      );
      return mapSubmissionJson(out);
    },
    upsertSubmission: async (params) => {
      const submittedAt = params.submittedAt ?? new Date().toISOString();
      if (params.existingSubmissionId) {
        const res = await runPsqlAsync(`
          WITH upd AS (
            UPDATE public.submissions
            SET submission_text = ${sqlString(params.submissionText)},
                file_storage_path = ${sqlString(params.fileStoragePath)},
                status = 'submitted',
                submitted_at = ${sqlString(submittedAt)}::timestamptz
            WHERE id = ${sqlString(params.existingSubmissionId)}
              AND status <> 'graded'
            RETURNING *
          )
          SELECT row_to_json(upd)::text FROM upd;
        `);
        if (res.status !== 0) throw new Error(res.stderr || res.stdout);
        return mapSubmissionJson(res.stdout);
      }
      const res = await runPsqlAsync(`
        INSERT INTO public.submissions (assignment_id, student_id, submission_text, file_storage_path, status, submitted_at)
        VALUES (${sqlString(params.assignmentId)}, ${sqlString(params.studentId)}, ${sqlString(params.submissionText)}, ${sqlString(params.fileStoragePath)}, 'submitted', ${sqlString(submittedAt)}::timestamptz)
        RETURNING row_to_json(submissions)::text;
      `);
      if (res.status !== 0) {
        if (res.stderr.includes("23505") || res.stderr.includes("uq_submissions_assignment_student")) {
          return null;
        }
        throw new Error(res.stderr || res.stdout);
      }
      return mapSubmissionJson(res.stdout);
    },
    listSubmissionsForAssignment: async (assignmentId) => {
      const out = execSql(
        `SELECT coalesce(json_agg(t ORDER BY t.submitted_at DESC), '[]'::json)::text FROM (SELECT * FROM public.submissions WHERE assignment_id = ${sqlString(assignmentId)}) t;`
      );
      return (JSON.parse(out) as Record<string, unknown>[]).map((r) =>
        mapSubmissionJson(JSON.stringify(r))!
      );
    },
    gradeSubmission: async (submissionId, params) => {
      const expectedClause = params.expectedSubmittedAt
        ? `AND submitted_at = ${sqlString(params.expectedSubmittedAt)}::timestamptz`
        : "";
      const res = await runPsqlAsync(`
        WITH upd AS (
          UPDATE public.submissions
          SET status = ${sqlString(params.status)},
              score = ${params.score === null ? "NULL" : params.score},
              feedback = ${sqlString(params.feedback)},
              graded_by = ${sqlString(params.gradedBy)},
              graded_at = now()
          WHERE id = ${sqlString(submissionId)}
            AND status <> 'graded'
            ${expectedClause}
          RETURNING *
        )
        SELECT row_to_json(upd)::text FROM upd;
      `);
      if (res.status !== 0) throw new Error(res.stderr || res.stdout);
      return mapSubmissionJson(res.stdout);
    },
    uploadSubmissionFile: async () => {},
  };
}

function createAssessmentFixture(maxScore = 100, dueAt: string | null = "2026-12-31T23:59:59+05:30") {
  const instructorId = randomUUID();
  const studentId = randomUUID();
  const courseId = randomUUID();
  const assignmentId = randomUUID();
  const instEmail = `inst_${instructorId.slice(0, 8)}@test.nexorium.in`;
  const stuEmail = `stu_${studentId.slice(0, 8)}@test.nexorium.in`;

  execSql(`
    INSERT INTO auth.users (id, email) VALUES
      (${sqlString(instructorId)}, ${sqlString(instEmail)}),
      (${sqlString(studentId)}, ${sqlString(stuEmail)});
    INSERT INTO public.profiles (id, email, full_name) VALUES
      (${sqlString(instructorId)}, ${sqlString(instEmail)}, 'DB Instructor'),
      (${sqlString(studentId)}, ${sqlString(stuEmail)}, 'DB Student')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.courses (id, title, slug, description, instructor_id, price_paise, status, requires_verified_student)
    VALUES (${sqlString(courseId)}, 'DB Assessment Course', ${sqlString("db-asg-" + courseId.slice(0, 8))}, 'Synthetic course', ${sqlString(instructorId)}, 0, 'published', false);
    INSERT INTO public.enrollments (student_id, course_id, status)
    VALUES (${sqlString(studentId)}, ${sqlString(courseId)}, 'active');
    INSERT INTO public.assignments (id, course_id, title, instructions, due_at, max_score, allow_file_upload, created_by)
    VALUES (${sqlString(assignmentId)}, ${sqlString(courseId)}, 'DB Assignment', 'Submit your design memo.', ${sqlString(dueAt)}, ${maxScore}, true, ${sqlString(instructorId)});
  `);

  return { instructorId, studentId, courseId, assignmentId };
}

describe.skipIf(!TEST_DATABASE_URL)("BUG-027 / P2-T03-C1 assessments real PostgreSQL integration", () => {
  it("persists assignments with timezone-aware due_at (IST normalized to UTC) and optional null due_at", () => {
    const f = createAssessmentFixture(100);
    const utcIso = execSql(`
      SELECT to_char(due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      FROM public.assignments WHERE id = ${sqlString(f.assignmentId)};
    `);
    expect(utcIso).toBe("2026-12-31T18:29:59Z");

    const nullDueId = randomUUID();
    execSql(`
      INSERT INTO public.assignments (id, course_id, title, instructions, due_at, max_score, allow_file_upload, created_by)
      VALUES (${sqlString(nullDueId)}, ${sqlString(f.courseId)}, 'Open Task', 'No deadline', NULL, 50, false, ${sqlString(f.instructorId)});
    `);
    const dueIsNull = execSql(`SELECT due_at IS NULL FROM public.assignments WHERE id = ${sqlString(nullDueId)};`);
    expect(dueIsNull).toBe("t");
  });

  it("enforces uq_submissions_assignment_student and score bounds trigger (0 <= score <= max_score)", () => {
    const f = createAssessmentFixture(50);
    const subId = randomUUID();

    execSql(`
      INSERT INTO public.submissions (id, assignment_id, student_id, submission_text, status)
      VALUES (${sqlString(subId)}, ${sqlString(f.assignmentId)}, ${sqlString(f.studentId)}, 'First draft', 'submitted');
    `);

    const dupRes = runPsql(`
      INSERT INTO public.submissions (assignment_id, student_id, submission_text, status)
      VALUES (${sqlString(f.assignmentId)}, ${sqlString(f.studentId)}, 'Second row', 'submitted');
    `);
    expect(dupRes.status).not.toBe(0);

    const highRes = runPsql(`
      UPDATE public.submissions SET status = 'graded', score = 51, feedback = 'Too high' WHERE id = ${sqlString(subId)};
    `);
    expect(highRes.status).not.toBe(0);

    const negRes = runPsql(`
      UPDATE public.submissions SET status = 'graded', score = -1, feedback = 'Negative' WHERE id = ${sqlString(subId)};
    `);
    expect(negRes.status).not.toBe(0);
  });

  it("TC-002/TC-017: preserves legitimate zero score, Hindi/Unicode feedback, and file reference via service+repo", async () => {
    const f = createAssessmentFixture(100, "2020-01-01T00:00:00Z");
    const subId = randomUUID();
    const feedback = "अच्छा प्रयास!\nLine 2: कृपया त्रुटि प्रबंधन जोड़ें — ✅";
    const filePath = `${f.studentId}/design-memo.pdf`;

    execSql(`
      INSERT INTO public.submissions (id, assignment_id, student_id, submission_text, file_storage_path, status, submitted_at)
      VALUES (${sqlString(subId)}, ${sqlString(f.assignmentId)}, ${sqlString(f.studentId)}, 'Draft submission', ${sqlString(filePath)}, 'submitted', '2019-12-29T10:00:00.123456Z');
    `);

    const repo = makePgRepository();
    const graded = await gradeSubmission(
      makeActor(f.instructorId, "instructor"),
      subId,
      {
        status: "graded",
        score: 0,
        feedback,
        expectedSubmittedAt: "2019-12-29T15:30:00.123456+05:30",
      },
      meta,
      { repo, audit: vi.fn() }
    );
    expect(graded.status).toBe("graded");
    expect(graded.score).toBe(0);
    expect(graded.feedback).toBe(feedback);
    expect(graded.fileStoragePath).toBe(filePath);

    // TC-016/TC-017: Expired deadline still lets student retrieve final consistent grade
    const studentView = await getMyAssignmentSubmission(
      makeActor(f.studentId, "student"),
      f.assignmentId,
      { repo, audit: vi.fn(), now: () => new Date("2026-12-26T10:00:00Z") }
    );
    expect(studentView.submission).toMatchObject({
      status: "graded",
      score: 0,
      percentage: 0,
      feedback,
      hasFile: true,
      canResubmit: false,
    });
  });

  it("TC-006/TC-008/TC-020: concurrent grading requests serialize cleanly; exactly one wins and grade stays immutable", async () => {
    const f = createAssessmentFixture(100);
    const subId = randomUUID();
    const submittedAt = "2026-12-20T10:00:00.654321Z";

    execSql(`
      INSERT INTO public.submissions (id, assignment_id, student_id, submission_text, status, submitted_at)
      VALUES (${sqlString(subId)}, ${sqlString(f.assignmentId)}, ${sqlString(f.studentId)}, 'Final attempt', 'submitted', ${sqlString(submittedAt)}::timestamptz);
    `);

    const repo = makePgRepository();
    const inst = makeActor(f.instructorId, "instructor");
    const [r1, r2] = await Promise.allSettled([
      gradeSubmission(
        inst,
        subId,
        { status: "graded", score: 85, feedback: "First concurrent grader", expectedSubmittedAt: submittedAt },
        meta,
        { repo, audit: vi.fn() }
      ),
      gradeSubmission(
        inst,
        subId,
        { status: "graded", score: 95, feedback: "Second concurrent grader", expectedSubmittedAt: submittedAt },
        meta,
        { repo, audit: vi.fn() }
      ),
    ]);

    const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
    const rejected = [r1, r2].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({
      statusCode: 409,
      code: "CONFLICT",
    });

    // Final DB state matches the single winning request
    const persisted = await repo.getSubmissionById(subId);
    expect(persisted?.status).toBe("graded");
    expect([85, 95]).toContain(persisted?.score);
    expect(persisted?.feedback).toBe(
      (fulfilled[0] as PromiseFulfilledResult<SubmissionDTO>).value.feedback
    );
  });

  it("TC-004/TC-005/TC-009/TC-011/TC-013: microsecond mismatch & concurrent resubmission never overwrite finalized grade or newer draft", async () => {
    const f = createAssessmentFixture(100);
    const subId = randomUUID();
    const v1 = "2026-12-20T10:00:00.123456Z";
    const v2 = "2026-12-20T10:00:00.123457Z"; // 1 microsecond newer

    expect(areSubmissionTimestampsEqual(v1, "2026-12-20T15:30:00.123456+05:30")).toBe(true);
    expect(areSubmissionTimestampsEqual(v1, v2)).toBe(false);

    execSql(`
      INSERT INTO public.submissions (id, assignment_id, student_id, submission_text, status, submitted_at)
      VALUES (${sqlString(subId)}, ${sqlString(f.assignmentId)}, ${sqlString(f.studentId)}, 'Draft v1', 'submitted', ${sqlString(v1)}::timestamptz);
    `);

    const repo = makePgRepository();
    const inst = makeActor(f.instructorId, "instructor");
    const student = makeActor(f.studentId, "student");

    // Student submits v2 (1 microsecond newer) before grade write lands
    execSql(`
      UPDATE public.submissions
      SET submission_text = 'Draft v2', submitted_at = ${sqlString(v2)}::timestamptz
      WHERE id = ${sqlString(subId)};
    `);

    await expect(
      gradeSubmission(
        inst,
        subId,
        { status: "graded", score: 60, feedback: "Stale grade for v1", expectedSubmittedAt: v1 },
        meta,
        { repo, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });

    // Confirm Draft v2 and empty feedback remain completely untouched
    const afterConflict = await repo.getSubmissionById(subId);
    expect(afterConflict?.submissionText).toBe("Draft v2");
    expect(afterConflict?.status).toBe("submitted");
    expect(afterConflict?.score).toBeNull();
    expect(afterConflict?.feedback).toBeNull();

    // Grade v2 successfully
    const graded = await gradeSubmission(
      inst,
      subId,
      { status: "graded", score: 90, feedback: "Reviewed v2", expectedSubmittedAt: v2 },
      meta,
      { repo, audit: vi.fn() }
    );
    expect(graded.status).toBe("graded");

    // Simulate student resubmission write racing after instructor graded (passes existingSubmissionId)
    const overwritten = await repo.upsertSubmission({
      assignmentId: f.assignmentId,
      studentId: f.studentId,
      submissionText: "Late overwrite attempt",
      fileStoragePath: null,
      submittedAt: "2026-12-21T10:00:00.000000Z",
      existingSubmissionId: subId,
    });
    expect(overwritten).toBeNull();

    // Service rejects student resubmission cleanly as 422
    await expect(
      submitAssignment(
        student,
        f.assignmentId,
        { submissionText: "Late overwrite attempt" },
        meta,
        null,
        { repo, audit: vi.fn(), now: () => new Date("2026-12-21T10:00:00Z") }
      )
    ).rejects.toMatchObject({ statusCode: 422 });

    // Finalized grade & feedback remain intact
    const finalRow = await repo.getSubmissionById(subId);
    expect(finalRow?.status).toBe("graded");
    expect(finalRow?.score).toBe(90);
    expect(finalRow?.feedback).toBe("Reviewed v2");
    expect(finalRow?.submissionText).toBe("Draft v2");
  });
});
