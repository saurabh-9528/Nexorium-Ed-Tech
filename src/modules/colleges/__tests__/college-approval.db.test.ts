import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { sql } from "../../../../tests/db/notification-postgres";

describe.skipIf(!process.env.NEXORIUM_TEST_DATABASE_URL)(
  "BUG-049 atomic college approval real PostgreSQL",
  () => {
    it("atomically approves a request, prevents concurrent duplicate colleges, links student profile, and restricts RPC grants", async () => {
      const adminId = randomUUID();
      const studentId = randomUUID();
      const requestId = randomUUID();
      const dupRequestId = randomUUID();

      await sql(`
        INSERT INTO auth.users (id, email) VALUES
          ('${adminId}', 'admin-${adminId}@nexorium.test'),
          ('${studentId}', 'stu-${studentId}@nexorium.test')
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.profiles (id, email, full_name, account_status, is_active) VALUES
          ('${adminId}', 'admin-${adminId}@nexorium.test', 'Admin', 'active', true),
          ('${studentId}', 'stu-${studentId}@nexorium.test', 'Student', 'active', true)
        ON CONFLICT (id) DO UPDATE SET account_status = 'active', is_active = true;

        INSERT INTO public.college_addition_requests (
          id, requested_by, proposed_name, university_name, state, district, status
        ) VALUES
          ('${requestId}', '${studentId}', 'Atomic Test Institute', 'Test Univ', 'Karnataka', 'Bengaluru', 'pending'),
          ('${dupRequestId}', '${studentId}', '  atomic  test institute ', 'Test Univ', 'karnataka', 'bengaluru', 'pending');

        INSERT INTO public.student_profiles (
          user_id, college_addition_request_id, registration_category, state, district,
          university_name, college_name_snapshot, degree, course, department,
          academic_year, semester, roll_number, verification_status
        ) VALUES (
          '${studentId}', '${requestId}', 'unlisted_college', 'Karnataka', 'Bengaluru',
          'Test Univ', 'Atomic Test Institute', 'B.Tech', 'CSE', 'CSE',
          2, 4, 'ROLL-${studentId.slice(0, 8)}', 'pending_review'
        );
      `);

      // Concurrent duplicate approval on the SAME request ID.
      const [r1, r2] = await Promise.all([
        sql(`SELECT public.approve_college_addition_request('${requestId}', '${adminId}', true, 'ati.ac.in', 'Verified');`),
        sql(`SELECT public.approve_college_addition_request('${requestId}', '${adminId}', true, 'ati.ac.in', 'Duplicate');`),
      ]);
      const parsed = [JSON.parse(r1), JSON.parse(r2)] as { outcome: string; collegeId?: string }[];
      const approved = parsed.filter((p) => p.outcome === "approved");
      const already = parsed.filter((p) => p.outcome === "already_processed");
      expect(approved).toHaveLength(1);
      expect(already).toHaveLength(1);

      const collegeId = approved[0]!.collegeId!;

      // Student profile awaiting request was linked atomically.
      const linked = await sql(`SELECT college_id FROM public.student_profiles WHERE user_id = '${studentId}';`);
      expect(linked).toBe(collegeId);

      // Approving a second normalized-duplicate request reuses the existing college (zero duplicates!).
      const r3 = JSON.parse(
        await sql(`SELECT public.approve_college_addition_request('${dupRequestId}', '${adminId}', false, NULL, 'Matched');`)
      ) as { outcome: string; collegeId: string; reusedExisting: boolean };
      expect(r3.outcome).toBe("approved");
      expect(r3.reusedExisting).toBe(true);
      expect(r3.collegeId).toBe(collegeId);

      const count = await sql(
        `SELECT count(*) FROM public.colleges WHERE normalized_name = 'atomic test institute' AND lower(state) = 'karnataka';`
      );
      expect(count).toBe("1");

      // Verify anon/authenticated cannot execute the RPC.
      const anonExec = await sql(
        `SELECT has_function_privilege('anon', 'public.approve_college_addition_request(uuid, uuid, boolean, text, text)', 'EXECUTE');`
      );
      const authExec = await sql(
        `SELECT has_function_privilege('authenticated', 'public.approve_college_addition_request(uuid, uuid, boolean, text, text)', 'EXECUTE');`
      );
      expect(anonExec).toBe("f");
      expect(authExec).toBe("f");
    });
  }
);
