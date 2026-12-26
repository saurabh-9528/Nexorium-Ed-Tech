import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const PID_FILE = path.join(os.tmpdir(), "nexorium-playwright-webserver.pid");

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export default async function globalTeardown() {
  if (!fs.existsSync(PID_FILE)) {
    return;
  }

  const raw = fs.readFileSync(PID_FILE, "utf8").trim();
  fs.rmSync(PID_FILE, { force: true });

  const pid = Number(raw);
  if (!Number.isInteger(pid) || pid <= 0) {
    return;
  }

  if (!isAlive(pid)) {
    return;
  }

  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return;
  }

  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline && isAlive(pid)) {
    await new Promise((r) => setTimeout(r, 100));
  }

  if (isAlive(pid)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // ignore if already gone
    }
  }
}
