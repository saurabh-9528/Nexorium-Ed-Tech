# 10 — Playwright Stability Audit

| Run | Start | End | Duration (s) | Passed / Failed / Skipped | Exit Code | Listening `:3000` | PID File Present |
| :---: | :--- | :--- | ---: | :---: | :---: | :---: | :---: |
| 1 | `14:12:50+05:30` | `14:13:18+05:30` | 28.28 | 15 / 0 / 0 | **0** | 0 | `False` |
| 2 | `14:13:18+05:30` | `14:13:55+05:30` | 36.89 | 15 / 0 / 0 | **0** | 0 | `False` |

## Review of `global-setup.ts` and `global-teardown.ts`
- **Safe process ownership:** Spawns `next start` directly with `shell: false`, stores only the spawned PID in `%TEMP%\nexorium-playwright-webserver.pid`, and kills only that PID on teardown.
- **Unrelated server preservation:** When `!process.env.CI` and `/api/v1/health` is already `200`, `global-setup.ts` returns without creating a PID file so unrelated dev servers are untouched.
- **Minor risk (P3):** If the Playwright runner itself crashes hard with `SIGKILL` before `globalTeardown` runs, the orphaned server PID file is cleaned on the next `globalSetup` run, though the crashed run's server process would need manual stop.
