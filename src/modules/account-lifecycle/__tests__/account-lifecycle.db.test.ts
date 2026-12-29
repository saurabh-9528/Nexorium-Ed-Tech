import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { sql } from "../../../../tests/db/notification-postgres";

describe.skipIf(!process.env.NEXORIUM_TEST_DATABASE_URL)(
  "P05C-04D account deletion requests & recovery tokens real PostgreSQL",
  () => {
    it("enforces single active deletion request per user, deadline CHECK, RLS, and ON DELETE RESTRICT", async () => {
      const userId = randomUUID();
      await sql(`
        INSERT INTO auth.users (id, email) VALUES ('${userId}', 'del-${userId}@nexorium.test');
        INSERT INTO public.profiles (id, email, full_name, account_status, is_active)
        VALUES ('${userId}', 'del-${userId}@nexorium.test', 'Del User', 'active', true)
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO public.account_deletion_requests (user_id, status, requested_at, recovery_deadline)
        VALUES ('${userId}', 'pending_recovery', now(), now() + interval '720 hours');
      `);

      // Duplicate active request rejected with 23505
      const dupRes = await sql(`
        CREATE TEMP TABLE _p05c04d_dup (state text);
        DO $$
        DECLARE v_state text;
        BEGIN
          INSERT INTO public.account_deletion_requests (user_id, status, requested_at, recovery_deadline)
          VALUES ('${userId}', 'pending_recovery', now(), now() + interval '720 hours');
          INSERT INTO _p05c04d_dup VALUES ('00000');
        EXCEPTION WHEN OTHERS THEN
          GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE;
          INSERT INTO _p05c04d_dup VALUES (v_state);
        END $$;
        SELECT state FROM _p05c04d_dup;
      `);
      expect(dupRes.trim()).toBe("23505");

      // Invalid deadline <= requested_at rejected with 23514
      const chkRes = await sql(`
        CREATE TEMP TABLE _p05c04d_chk (state text);
        DO $$
        DECLARE v_state text;
        BEGIN
          INSERT INTO public.account_deletion_requests (user_id, status, requested_at, recovery_deadline)
          VALUES ('${userId}', 'cancelled', now(), now());
          INSERT INTO _p05c04d_chk VALUES ('00000');
        EXCEPTION WHEN OTHERS THEN
          GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE;
          INSERT INTO _p05c04d_chk VALUES (v_state);
        END $$;
        SELECT state FROM _p05c04d_chk;
      `);
      expect(chkRes.trim()).toBe("23514");

      // Profile hard delete blocked while deletion request exists (23503)
      const delRes = await sql(`
        CREATE TEMP TABLE _p05c04d_del (state text);
        DO $$
        DECLARE v_state text;
        BEGIN
          DELETE FROM auth.users WHERE id = '${userId}';
          INSERT INTO _p05c04d_del VALUES ('00000');
        EXCEPTION WHEN OTHERS THEN
          GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE;
          INSERT INTO _p05c04d_del VALUES (v_state);
        END $$;
        SELECT state FROM _p05c04d_del;
      `);
      expect(delRes.trim()).toBe("23503");

      // RLS enabled on both tables
      const rlsCount = await sql(`
        SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname IN ('account_deletion_requests', 'account_recovery_tokens')
          AND c.relrowsecurity = true;
      `);
      expect(rlsCount.trim()).toBe("2");
    });
  }
);
