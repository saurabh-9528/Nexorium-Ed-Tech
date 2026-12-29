import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assertLocalTestDatabaseUrl, redactSecrets } from "./config";

export function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "NULL";
    return String(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "ARRAY[]::text[]";
    return `ARRAY[${value.map((v) => sqlLiteral(String(v))).join(",")}]::text[]`;
  }
  const raw = typeof value === "object" ? JSON.stringify(value) : String(value);
  // Strip NUL bytes (rejected by PostgreSQL UTF-8 encoding) and escape single quotes
  // safely under standard_conforming_strings=on.
  const str = raw.replaceAll("\0", "");
  return `'${str.replaceAll("'", "''")}'`;
}

export function execSql(databaseUrl: string, statement: string, timeoutMs = 300_000): Promise<string> {
  const safeUrl = assertLocalTestDatabaseUrl(databaseUrl);
  const psqlBin = process.env.NEXORIUM_PSQL_PATH || "psql";
  return new Promise((resolve, reject) => {
    const child = spawn(psqlBin, ["-XqAt", "-v", "ON_ERROR_STOP=1", safeUrl], {
      timeout: timeoutMs,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (err) => reject(new Error(redactSecrets(err.message))));
    child.stdin.on("error", (err) => reject(new Error(redactSecrets(err.message))));
    child.on("close", (code) => {
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(new Error(redactSecrets(`SQL execution failed (exit ${code}): ${stderr.trim()}`)));
      }
    });
    child.stdin.end(statement);
  });
}

export function execSqlFile(databaseUrl: string, filePath: string, timeoutMs = 600_000): Promise<string> {
  const safeUrl = assertLocalTestDatabaseUrl(databaseUrl);
  const psqlBin = process.env.NEXORIUM_PSQL_PATH || "psql";
  return new Promise((resolve, reject) => {
    const child = spawn(psqlBin, ["-XqAt", "-v", "ON_ERROR_STOP=1", "-f", filePath, safeUrl], {
      timeout: timeoutMs,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });
    child.on("error", (err) => reject(new Error(redactSecrets(err.message))));
    child.on("close", (code) => {
      if (code === 0) {
        resolve(stdout.trim());
      } else {
        reject(new Error(redactSecrets(`SQL file execution failed (exit ${code}): ${stderr.trim()}`)));
      }
    });
  });
}

export function createTempSqlFile(prefix: string): string {
  return path.join(os.tmpdir(), `${prefix}-${process.pid}-${Date.now()}.sql`);
}

export function removeTempFile(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // Best-effort cleanup
  }
}
