# Phase 02 - Environment and Isolation Verification

- **PostgreSQL Server Binary:** `C:\Program Files\PostgreSQL\16\bin\postgres.exe` — **PostgreSQL 16.16** (64-bit, Visual C++ build 1944)
- **PostgreSQL Client Binary:** `C:\Program Files\PostgreSQL\16\bin\psql.exe` — **16.16**
- **CI Parity:** Matches `.github/workflows/ci.yml` (`postgres:16`).
- **Existing local PG installations discovered:** `C:\Program Files\PostgreSQL\16` and `C:\Program Files\PostgreSQL\19` (neither service modified, stopped, or connected to).
- **PATH status:** `psql`, `pg_ctl`, `initdb`, `pg_isready`, `createdb`, `docker`, `supabase` not on PATH; verified absolute PG 16 paths used.
- **Disposable Clusters:**
  - Round 1: `127.0.0.1:55432`, data dir `<scratch>/pg16-round1-data`, loopback-only `trust` auth, `max_connections=50`.
  - Round 2: `127.0.0.1:55433`, data dir `<scratch>/pg16-round2-data`, loopback-only `trust` auth, `max_connections=50`.
- **Identity checks before writes:**
  - Round 1: `postgres|postgres|127.0.0.1|55432|.../pg16-round1-data|PostgreSQL 16.16...`
  - Round 2: `postgres|postgres|127.0.0.1|55433|.../pg16-round2-data|PostgreSQL 16.16...`
- **Isolation:** Process-scoped env vars only (`PGHOST`, `PGPORT`, `PGUSER`, `NEXORIUM_PSQL_PATH`, `NEXORIUM_TEST_DATABASE_URL`, `NEXORIUM_ISOLATED_OUTBOX`, `NEXORIUM_EVENT_INTEGRATION`), cleared in `finally`. Zero `.env*` edits. Zero production/staging/shared DB connections. Zero Windows service registrations.
- **Safety Guard Verified:** `tests/db/notification-postgres.ts` enforces `^postgresql:\/\/postgres@127\.0\.0\.1:\d{4,5}\/\w*test\w*$`.
