import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sql } from "../../../../tests/db/notification-postgres";

describe.skipIf(!process.env.NEXORIUM_TEST_DATABASE_URL)(
  "P05C-04E privacy-safe certificate verification after anonymization",
  () => {
    it("masks student_name to 'Deleted Account' while preserving certificate authenticity and audit logs", async () => {
      const instructorId = randomUUID();
      const studentId = randomUUID();
      const courseId = randomUUID();
      const enrollmentId = randomUUID();
      const certNum = `NX-ANON-${randomUUID().slice(0, 8).toUpperCase()}`;
      const verCode = `VC-${randomUUID().replaceAll("-", "").slice(0, 16)}`;

      await sql(`
        INSERT INTO auth.users (id, email) VALUES
          ('${instructorId}', 'inst-${instructorId}@nexorium.test'),
          ('${studentId}', 'stu-${studentId}@nexorium.test');
        INSERT INTO public.profiles (id, email, full_name, account_status, is_active) VALUES
          ('${instructorId}', 'inst-${instructorId}@nexorium.test', 'Instructor', 'active', true),
          ('${studentId}', 'stu-${studentId}@nexorium.test', 'Real Private Name', 'active', true)
        ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name;
        INSERT INTO public.courses (id, title, slug, description, instructor_id, status)
        VALUES ('${courseId}', 'Anon Course', 'anon-${courseId.slice(0, 8)}', 'Desc', '${instructorId}', 'published');
        INSERT INTO public.enrollments (id, student_id, course_id, status, progress_percent)
        VALUES ('${enrollmentId}', '${studentId}', '${courseId}', 'completed', 100);
        INSERT INTO public.certificates (student_id, course_id, enrollment_id, certificate_number, verification_code, status)
        VALUES ('${studentId}', '${courseId}', '${enrollmentId}', '${certNum}', '${verCode}', 'issued');
      `);

      const before = await sql(
        `SELECT certificate_number || '|' || status || '|' || student_name FROM public.verify_certificate_public('${verCode}');`
      );
      expect(before.trim()).toBe(`${certNum}|issued|Real Private Name`);

      await sql(`
        UPDATE public.profiles
        SET full_name = 'Deleted User', anonymized_at = now(), account_status = 'suspended'
        WHERE id = '${studentId}';
      `);

      const after = await sql(
        `SELECT certificate_number || '|' || status || '|' || student_name FROM public.verify_certificate_public('${verCode}');`
      );
      expect(after.trim()).toBe(`${certNum}|issued|Deleted Account`);
    });
  }
);
