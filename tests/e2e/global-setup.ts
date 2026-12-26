import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HEALTH_URL = "http://127.0.0.1:3000/api/v1/health";
const PID_FILE = path.join(os.tmpdir(), "nexorium-playwright-webserver.pid");

async function isHealthy(): Promise<boolean> {
  try {
    const res = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

export default async function globalSetup() {
  if (fs.existsSync(PID_FILE)) {
    fs.rmSync(PID_FILE, { force: true });
  }

  // Respect an already-running local server when not in CI.
  if (await isHealthy()) {
    if (process.env.CI) {
      throw new Error(`${HEALTH_URL} is already in use in CI.`);
    }
    return;
  }

  const nextBin = path.resolve(process.cwd(), "node_modules/next/dist/bin/next");
  const child = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", "3000"], {
    cwd: process.cwd(),
    shell: false,
    stdio: "ignore",
    detached: false,
    env: {
      ...process.env,
      NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3000",
      NEXT_PUBLIC_SUPABASE_URL: "https://placeholder-test.supabase.co",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "placeholder-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "placeholder-service-role-key",
    },
  });

  if (!child.pid) {
    throw new Error("Failed to spawn Next.js server for Playwright E2E.");
  }

  // Do not let the child process handle keep the Playwright runner event loop alive.
  child.unref();
  fs.writeFileSync(PID_FILE, String(child.pid), "utf8");

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      fs.rmSync(PID_FILE, { force: true });
      throw new Error(`Playwright E2E server exited early with code ${child.exitCode}.`);
    }
    if (await isHealthy()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  try {
    process.kill(child.pid, "SIGTERM");
  } catch {
    // ignore
  }
  fs.rmSync(PID_FILE, { force: true });
  throw new Error(`Timed out waiting for ${HEALTH_URL}.`);
}
