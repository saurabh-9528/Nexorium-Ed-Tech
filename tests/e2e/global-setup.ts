import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HEALTH_URL = "http://127.0.0.1:3000/api/v1/health";
const PID_FILE = path.join(os.tmpdir(), "nexorium-playwright-webserver.pid");
const HLS_SPEC_FILENAMES = [
  "adaptive-hls-player.spec.ts",
  "adaptive-hls-lifecycle.spec.ts",
  "adaptive-hls-renewal.spec.ts",
  "adaptive-hls-resume.spec.ts",
] as const;
const PLAYWRIGHT_VALUE_OPTIONS = new Set([
  "--config",
  "-c",
  "--project",
  "--grep",
  "-g",
  "--grep-invert",
  "--reporter",
  "--workers",
  "-j",
  "--shard",
  "--timeout",
  "--output",
  "--test-list",
  "--test-list-file",
  "--max-failures",
  "--repeat-each",
  "--retries",
]);

function isPathAncestorOrSame(candidatePath: string, targetPath: string): boolean {
  const rel = path.relative(candidatePath, targetPath);
  return rel === "" || (!rel.startsWith(`..${path.sep}`) && rel !== ".." && !path.isAbsolute(rel));
}

function filterMayIncludeHlsSpecs(argv: string[]): boolean {
  const testIndex = argv.indexOf("test");
  const tail = testIndex >= 0 ? argv.slice(testIndex + 1) : [];
  const positional: string[] = [];
  for (let index = 0; index < tail.length; index += 1) {
    const token = tail[index];
    if (!token) continue;
    if (token === "--") {
      positional.push(...tail.slice(index + 1).filter(Boolean));
      break;
    }
    if (token.startsWith("-")) {
      const flag = token.split("=")[0];
      if (flag && !token.includes("=") && PLAYWRIGHT_VALUE_OPTIONS.has(flag)) {
        index += 1;
      }
      continue;
    }
    positional.push(token);
  }
  if (positional.length === 0) return true;
  const hlsDir = path.resolve(process.cwd(), "tests/e2e");
  return positional.some((token) => {
    const normalized = token.replace(/\\/g, "/").toLowerCase();
    if (normalized.includes("adaptive-hls") || normalized.includes("hls")) return true;
    if (normalized === "*" || normalized === ".*") return true;
    const resolvedFilter = path.resolve(process.cwd(), token);
    return HLS_SPEC_FILENAMES.some((filename) =>
      isPathAncestorOrSame(resolvedFilter, path.join(hlsDir, filename))
    );
  });
}

export function shouldPrepareHlsFixtures(
  argv: string[] = process.argv,
  env: Record<string, string | undefined> = process.env
): boolean {
  if (env.HLS_FIXTURE_SKIP_PREPARE === "1") return false;
  if (env.HLS_FIXTURE_FORCE_PREPARE === "1") return true;
  return filterMayIncludeHlsSpecs(argv);
}

async function prepareHlsFixtures(): Promise<void> {
  const scriptPath = path.resolve(process.cwd(), "scripts/prepare-hls-fixture.mjs");
  if (!fs.existsSync(scriptPath)) {
    throw new Error(
      `HLS fixture preparation script not found at ${scriptPath}. Run "npm run fixtures:hls:prepare" from the repository root.`
    );
  }
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], {
      cwd: process.cwd(),
      shell: false,
      stdio: "inherit",
      env: process.env,
    });
    child.on("error", (error) => reject(error));
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `HLS fixture preparation failed with exit code ${code}. Run "npm run fixtures:hls:prepare" for an actionable error.`
          )
        );
      }
    });
  });
}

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

  // Prepare synthetic HLS fixtures once per Playwright run before any worker starts.
  // Unrelated browser-only subsets that filter to non-HLS spec files skip FFmpeg.
  if (shouldPrepareHlsFixtures()) {
    await prepareHlsFixtures();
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
