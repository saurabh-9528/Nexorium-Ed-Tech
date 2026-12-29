import fs from "node:fs";
import { createTempSqlFile, execSql, execSqlFile, removeTempFile, sqlLiteral } from "./db";

export interface RollbackResult {
  runId: string;
  dryRun: boolean;
  revertedInserts: number;
  revertedUpdates: number;
  refused: number;
  refusalReasons: string[];
}

interface RollbackCandidate {
  id: number;
  college_id: string;
  aishe_code: string;
  action: "insert" | "update";
  before_state: Record<string, unknown> | null;
  exists_now: boolean;
  curated: boolean;
  partner: boolean;
  student_refs: number;
  role_refs: number;
}

export async function rollbackRun(
  databaseUrl: string,
  runId: string,
  dryRun = true
): Promise<RollbackResult> {
  // Single set-based query (avoids per-row subprocess overhead on 72k+ row runs).
  const changesOut = await execSql(
    databaseUrl,
    `SELECT coalesce(json_agg(row_to_json(q)), '[]'::json)::text FROM (
      SELECT
        c.id,
        c.college_id,
        c.aishe_code,
        c.action,
        c.before_state,
        (col.id IS NOT NULL) AS exists_now,
        coalesce(col.is_manually_curated, false) AS curated,
        coalesce(col.is_partner, false) AS partner,
        coalesce(sp.cnt, 0) AS student_refs,
        coalesce(ur.cnt, 0) AS role_refs
      FROM institution_import.import_changes c
      LEFT JOIN public.colleges col ON col.id = c.college_id
      LEFT JOIN (
        SELECT college_id, count(*)::int AS cnt
        FROM public.student_profiles
        WHERE college_id IS NOT NULL
        GROUP BY college_id
      ) sp ON sp.college_id = c.college_id
      LEFT JOIN (
        SELECT college_id, count(*)::int AS cnt
        FROM public.user_roles
        WHERE college_id IS NOT NULL
        GROUP BY college_id
      ) ur ON ur.college_id = c.college_id
      WHERE c.run_id = ${sqlLiteral(runId)}::uuid
      ORDER BY c.id DESC
    ) q;`
  );
  const changes = JSON.parse(changesOut || "[]") as RollbackCandidate[];

  let revertedInserts = 0;
  let revertedUpdates = 0;
  let refused = 0;
  const refusalReasons: string[] = [];

  const tmpFile = createTempSqlFile("aishe-rollback");
  let fd: number | null = null;
  try {
    if (!dryRun) {
      fd = fs.openSync(tmpFile, "w");
      fs.writeSync(fd, "BEGIN;\n");
      fs.writeSync(fd, "SET standard_conforming_strings = on;\n");
    }

    for (const ch of changes) {
      if (!ch.exists_now) {
        refused++;
        if (refusalReasons.length < 100) refusalReasons.push(`${ch.aishe_code}: missing`);
        continue;
      }
      if (ch.curated || ch.partner) {
        refused++;
        if (refusalReasons.length < 100) refusalReasons.push(`${ch.aishe_code}: protected_curated_or_partner`);
        continue;
      }

      if (ch.action === "insert") {
        if (ch.student_refs > 0 || ch.role_refs > 0) {
          refused++;
          if (refusalReasons.length < 100) refusalReasons.push(`${ch.aishe_code}: referenced_by_students_or_roles`);
          continue;
        }
        revertedInserts++;
        if (fd !== null) {
          fs.writeSync(
            fd,
            `DELETE FROM public.colleges WHERE id = ${sqlLiteral(ch.college_id)}::uuid AND is_manually_curated = false AND is_partner = false;\n`
          );
        }
      } else if (ch.action === "update" && ch.before_state) {
        const sets = Object.entries(ch.before_state).map(([k, v]) => `${k} = ${sqlLiteral(v)}`);
        if (sets.length === 0) continue;
        revertedUpdates++;
        if (fd !== null) {
          fs.writeSync(
            fd,
            `UPDATE public.colleges SET ${sets.join(", ")} WHERE id = ${sqlLiteral(ch.college_id)}::uuid AND is_manually_curated = false AND is_partner = false;\n`
          );
        }
      }
    }

    if (fd !== null) {
      const rbStatus = refused === 0 ? "rolled_back" : revertedInserts + revertedUpdates > 0 ? "partial" : "refused";
      fs.writeSync(
        fd,
        `UPDATE institution_import.import_runs
         SET rollback_status = ${sqlLiteral(rbStatus)},
             status = CASE WHEN ${sqlLiteral(rbStatus)} = 'rolled_back' THEN 'rolled_back' ELSE status END
         WHERE run_id = ${sqlLiteral(runId)}::uuid;
         COMMIT;\n`
      );
      fs.closeSync(fd);
      fd = null;
      await execSqlFile(databaseUrl, tmpFile, 600_000);
    }
  } finally {
    if (fd !== null) fs.closeSync(fd);
    removeTempFile(tmpFile);
  }

  return { runId, dryRun, revertedInserts, revertedUpdates, refused, refusalReasons };
}
