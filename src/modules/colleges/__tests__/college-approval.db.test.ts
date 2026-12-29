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

    it("hardens search_colleges_ranked: SECURITY INVOKER, pinned empty search_path, service_role-only EXECUTE, active-only ranking", async () => {
      const fn = "public.search_colleges_ranked(text, text, text, text, text, text, text, text, boolean, integer, integer)";
      const meta = await sql(`
        SELECT
          p.prosecdef::text || '|' ||
          EXISTS (
            SELECT 1 FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) AS cfg
            WHERE cfg LIKE 'search_path=%'
          )::text || '|' ||
          has_function_privilege('anon', '${fn}', 'EXECUTE')::text || '|' ||
          has_function_privilege('authenticated', '${fn}', 'EXECUTE')::text || '|' ||
          has_function_privilege('service_role', '${fn}', 'EXECUTE')::text
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'search_colleges_ranked';
      `);
      expect(meta).toBe("false|true|false|false|true");

      const activeId = randomUUID();
      const inactiveId = randomUUID();
      const uniqueState = `Searchstate ${randomUUID().slice(0, 8)}`;
      const code = `C-99${randomUUID().replace(/\D/g, "").padEnd(9, "7").slice(0, 9)}`;

      await sql(`
        INSERT INTO public.colleges (
          id, name, normalized_name, aishe_code, state, district, is_partner, is_active,
          institution_category, verified_aliases, allowed_email_domains
        ) VALUES
          ('${activeId}', 'Zeta Search Hardened Institute', 'zeta search hardened institute', '${code}', '${uniqueState}', 'Hardened District', false, true, 'college', ARRAY['ZSHI'], ARRAY['private-search.edu']),
          ('${inactiveId}', 'Zeta Search Hardened Institute Inactive', 'zeta search hardened institute inactive', '${code}X', '${uniqueState}', 'Hardened District', false, false, 'college', ARRAY['ZSHII'], ARRAY['private-search.edu']);
      `);

      try {
        const byCode = await sql(
          `SELECT id::text || '|' || rank_score || '|' || total_count FROM public.search_colleges_ranked('${code}', '${uniqueState}', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 20, 0);`
        );
        expect(byCode).toBe(`${activeId}|10|1`);

        const byText = await sql(`
          SELECT string_agg(id::text, ',') FROM public.search_colleges_ranked('zeta search hardened', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 20, 0)
          WHERE id = '${inactiveId}' OR id = '${activeId}';
        `);
        expect(byText).toBe(activeId);

        const filtered = await sql(`
          SELECT string_agg(id::text, ',') FROM public.search_colleges_ranked(NULL, '${uniqueState}', 'Hardened District', NULL, 'college', NULL, NULL, NULL, false, 20, 0);
        `);
        expect(filtered).toBe(activeId);

        const pastEnd = await sql(`
          SELECT count(*) FROM public.search_colleges_ranked('${code}', '${uniqueState}', NULL, NULL, NULL, NULL, NULL, NULL, NULL, 20, 50);
        `);
        expect(pastEnd).toBe("0");
      } finally {
        await sql(`DELETE FROM public.colleges WHERE id IN ('${activeId}', '${inactiveId}');`);
      }
    });
  }
);
