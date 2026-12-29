# Phase 03 - Test Environment

- **Node.js:** `C:\Program Files\nodejs\node.exe`
- **Package Versions:** `@supabase/ssr` `0.6.1`, `@supabase/supabase-js` `2.120.0`, `next` `16.5.3`, `@playwright/test` `1.65.2`, `vitest` `5.1.2`
- **Docker:** `NOT_ON_PATH` (`C:\Program Files\Docker\Docker` absent, `Docker Desktop.exe` absent)
- **Supabase CLI:** `NOT_ON_PATH` (`node_modules\.bin\supabase.cmd` absent, `supabase\config.toml` absent)
- **Selected Option:** **Option C** (mocked SSR unit tests + static review + production-build unauthenticated & responsive Playwright checks)
- **Production Safety:** Zero production Supabase, SMTP, or real accounts touched.
