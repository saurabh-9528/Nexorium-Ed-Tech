import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sql } from "../../../tests/db/notification-postgres";

describe.skipIf(!process.env.NEXORIUM_TEST_DATABASE_URL)(
  "P05C-04B account integrity, audit immutability, and certificate preservation",
  () => {
    it("enforces ON DELETE RESTRICT on audit_logs.actor_id and certificates.student_id while keeping trg_audit_logs_immutable enabled", async () => {
      const fkAudit = await sql(
        `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'audit_logs_actor_id_fkey';`
      );
      const fkCert = await sql(
        `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'certificates_student_id_fkey';`
      );
      const trgEnabled = await sql(
        `SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_audit_logs_immutable';`
      );

      expect(fkAudit.trim()).toContain("ON DELETE RESTRICT");
      expect(fkCert.trim()).toContain("ON DELETE RESTRICT");
      expect(trgEnabled.trim()).toBe("O");
    });

    it("blocks deleting an account with audit_logs via SQLSTATE 23503 and keeps direct audit mutations blocked (P0001)", async () => {
      const userId = randomUUID();
      await sql(`
        INSERT INTO auth.users (id, email) VALUES ('${userId}', 'audit-${userId}@nexorium.test');
        INSERT INTO public.profiles (id, email, full_name, account_status, is_active)
        VALUES ('${userId}', 'audit-${userId}@nexorium.test', 'Audit Test', 'active', true)
        ON CONFLICT (id) DO NOTHING;
        INSERT INTO public.audit_logs (actor_id, actor_role, action, target_type, target_id)
        VALUES ('${userId}', 'student', 'p05c04b.test', 'profile', '${userId}');
      `);

      const deleteResult = await sql(`
        CREATE TEMP TABLE _p05c04b_r1 (state text, msg text);
        DO $$
        DECLARE v_state text; v_msg text;
        BEGIN
          DELETE FROM auth.users WHERE id = '${userId}';
          INSERT INTO _p05c04b_r1 VALUES ('00000', 'DELETED');
        EXCEPTION WHEN OTHERS THEN
          GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
          INSERT INTO _p05c04b_r1 VALUES (v_state, v_msg);
        END $$;
        SELECT state || '|' || msg FROM _p05c04b_r1;
      `);

      expect(deleteResult).toContain("23503|");
      expect(deleteResult).toContain("audit_logs_actor_id_fkey");

      const updateAuditResult = await sql(`
        CREATE TEMP TABLE _p05c04b_r2 (state text, msg text);
        DO $$
        DECLARE v_state text; v_msg text;
        BEGIN
          UPDATE public.audit_logs SET action = 'tampered' WHERE actor_id = '${userId}';
          INSERT INTO _p05c04b_r2 VALUES ('00000', 'UPDATED');
        EXCEPTION WHEN OTHERS THEN
          GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
          INSERT INTO _p05c04b_r2 VALUES (v_state, v_msg);
        END $$;
        SELECT state || '|' || msg FROM _p05c04b_r2;
      `);
      expect(updateAuditResult).toContain("P0001|");
      expect(updateAuditResult).toContain("audit_logs is append-only");

      const stillExists = await sql(
        `SELECT count(*) FROM auth.users WHERE id = '${userId}';`
      );
      expect(stillExists.trim()).toBe("1");
    });

    it("blocks deleting a student with an issued certificate even when no audit rows exist (SQLSTATE 23503)", async () => {
      const instructorId = randomUUID();
      const studentId = randomUUID();
      const courseId = randomUUID();
      const enrollmentId = randomUUID();
      const certNum = `NX-P05C04B-${randomUUID().slice(0, 8).toUpperCase()}`;
      const verCode = `VC-${randomUUID().replaceAll("-", "").slice(0, 16)}`;

      await sql(`
        INSERT INTO auth.users (id, email) VALUES
          ('${instructorId}', 'inst-${instructorId}@nexorium.test'),
          ('${studentId}', 'stu-${studentId}@nexorium.test');
        INSERT INTO public.profiles (id, email, full_name, account_status, is_active) VALUES
          ('${instructorId}', 'inst-${instructorId}@nexorium.test', 'Instructor', 'active', true),
          ('${studentId}', 'stu-${studentId}@nexorium.test', 'Certified Student', 'active', true)
        ON CONFLICT (id) DO NOTHING;
        INSERT INTO public.courses (id, title, slug, description, instructor_id, status)
        VALUES ('${courseId}', 'Integrity Course', 'integrity-${courseId.slice(0, 8)}', 'Desc', '${instructorId}', 'published');
        INSERT INTO public.enrollments (id, student_id, course_id, status, progress_percent)
        VALUES ('${enrollmentId}', '${studentId}', '${courseId}', 'completed', 100);
        INSERT INTO public.certificates (student_id, course_id, enrollment_id, certificate_number, verification_code, status)
        VALUES ('${studentId}', '${courseId}', '${enrollmentId}', '${certNum}', '${verCode}', 'issued');
      `);

      const deleteStudentResult = await sql(`
        CREATE TEMP TABLE _p05c04b_r3 (state text, msg text);
        DO $$
        DECLARE v_state text; v_msg text;
        BEGIN
          DELETE FROM auth.users WHERE id = '${studentId}';
          INSERT INTO _p05c04b_r3 VALUES ('00000', 'DELETED');
        EXCEPTION WHEN OTHERS THEN
          GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT;
          INSERT INTO _p05c04b_r3 VALUES (v_state, v_msg);
        END $$;
        SELECT state || '|' || msg FROM _p05c04b_r3;
      `);

      expect(deleteStudentResult).toContain("23503|");
      expect(deleteStudentResult).toContain("certificates_student_id_fkey");

      const certLookup = await sql(
        `SELECT certificate_number || '|' || status FROM public.verify_certificate_public('${verCode}');`
      );
      expect(certLookup.trim()).toBe(`${certNum}|issued`);
    });
  }
);
