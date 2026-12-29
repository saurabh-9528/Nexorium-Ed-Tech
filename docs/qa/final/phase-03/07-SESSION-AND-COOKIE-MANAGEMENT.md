# Phase 03 - Session and Cookie Management

- **Proxy & Redirect Cookie Propagation (Category B — `PASS`):**
  - `src/__tests__/proxy.test.ts`: **34/34 passed**.
  - `src/__tests__/proxy-cookie-propagation.test.ts`: **14/14 passed**.
  - Confirmed `supabase.auth.getUser()` is the sole validation call (`getSession()` never called).
  - Confirmed refreshed tokens, deletion instructions (`Max-Age=0`, past `Expires`), chunked cookies (`.0`, `.1`, `-code-verifier`), and all supported attributes (`Path`, `Domain`, `HttpOnly`, `Secure`, `SameSite`, `Max-Age`, `Expires`, `Partitioned`, `Priority`) survive both pass-through and `307` redirect responses as separate `Set-Cookie` headers.
- **Live Supabase JWT Rotation (Category E — `BLOCKED`):** Not executed against a live Supabase Auth server (no Docker / Supabase CLI locally).
