import fs from "node:fs";
import { createTempSqlFile, execSql, execSqlFile, removeTempFile, sqlLiteral } from "./db";
import { planOperations } from "./planner";
import type { ExistingCollegeSnapshot, ImportPlanSummary, PlannedOperation, RawInstitutionRow } from "./types";

const ADVISORY_LOCK_KEY = "2026122704";

export async function fetchExistingByAishe(
  databaseUrl: string,
  codes: string[]
): Promise<Map<string, ExistingCollegeSnapshot>> {
  const map = new Map<string, ExistingCollegeSnapshot>();
  if (codes.length === 0) return map;

  const chunkSize = 2000;
  for (let i = 0; i < codes.length; i += chunkSize) {
    const slice = codes.slice(i, i + chunkSize);
    const inList = slice.map((c) => sqlLiteral(c.toUpperCase())).join(",");
    const out = await execSql(
      databaseUrl,
      `SELECT coalesce(json_agg(row_to_json(t)), '[]'::json)::text FROM (
        SELECT id, aishe_code, name, normalized_name, institution_category,
               institution_type, management_type, state, district, city, pin_code,
               university_name, university_aishe_code, university_type,
               website_url, establishment_year, location_type,
               is_partner, is_active, is_manually_curated, allowed_email_domains,
               source_export_date::text, acronym_candidates, verified_aliases,
               updated_at::text
        FROM public.colleges
        WHERE aishe_code IN (${inList})
      ) t;`
    );
    const rows = JSON.parse(out || "[]") as ExistingCollegeSnapshot[];
    for (const r of rows) {
      map.set(r.aishe_code.toUpperCase(), r);
    }
  }
  return map;
}

export interface ExecuteImportOptions {
  databaseUrl: string;
  datasetChecksum: string;
  datasetSource: string;
  sourceExportDate: string;
  eligibleRows: RawInstitutionRow[];
  totalRows: number;
  reviewCount: number;
  rejectedCount: number;
  batchSize?: number;
  dryRun?: boolean;
}

export interface ExecuteImportResult {
  runId: string | null;
  mode: "dry_run" | "import";
  summary: ImportPlanSummary;
  durationMs: number;
  ops: PlannedOperation[];
}

export async function executeImport(opts: ExecuteImportOptions): Promise<ExecuteImportResult> {
  const start = Date.now();
  const batchSize = Math.max(1, Math.min(2000, opts.batchSize ?? 500));
  const codes = opts.eligibleRows.map((r) => r.aishe_code!.toUpperCase());
  const existingMap = await fetchExistingByAishe(opts.databaseUrl, codes);
  const { ops, summary } = planOperations(opts.eligibleRows, existingMap);

  if (opts.dryRun) {
    return {
      runId: null,
      mode: "dry_run",
      summary,
      durationMs: Date.now() - start,
      ops,
    };
  }

  const runIdOut = await execSql(
    opts.databaseUrl,
    `INSERT INTO institution_import.import_runs (
      dataset_checksum, dataset_source, source_export_date, import_mode,
      total_records, eligible_records, review_records, rejected_records, status
    ) VALUES (
      ${sqlLiteral(opts.datasetChecksum)},
      ${sqlLiteral(opts.datasetSource)},
      ${sqlLiteral(opts.sourceExportDate)}::date,
      'import',
      ${opts.totalRows},
      ${opts.eligibleRows.length},
      ${opts.reviewCount},
      ${opts.rejectedCount},
      'running'
    ) RETURNING run_id::text;`
  );
  const runId = runIdOut.trim();

  const inserts = ops.filter((o) => o.action === "insert_candidate");
  const updates = ops.filter((o) => o.action === "update_candidate");
  const conflicts = ops.filter((o) => o.action === "duplicate_conflict");

  const tmpFile = createTempSqlFile("aishe-import");
  let fd: number | null = null;
  try {
    fd = fs.openSync(tmpFile, "w");
    fs.writeSync(fd, "BEGIN;\n");
    fs.writeSync(fd, "SET standard_conforming_strings = on;\n");
    fs.writeSync(fd, `SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_KEY});\n`);

    // Batch inserts — new records ALWAYS default to is_partner=false, is_active=false,
    // is_manually_curated=false, allowed_email_domains='{}'.
    for (let i = 0; i < inserts.length; i += batchSize) {
      const batch = inserts.slice(i, i + batchSize);
      for (const op of batch) {
        const r = op.row;
        const srcId = `${r.source_file ?? "aishe"}:${r.source_row_number}`;
        fs.writeSync(
          fd,
          `WITH ins AS (
            INSERT INTO public.colleges (
              name, normalized_name, aishe_code, institution_category, institution_type,
              management_type, state, district, city, pin_code, university_name,
              university_aishe_code, university_type, website_url, establishment_year,
              location_type, acronym_candidates, verified_aliases,
              source_name, source_export_date, source_record_identifier, last_imported_at,
              is_manually_curated, is_partner, is_active, allowed_email_domains
            ) VALUES (
              ${sqlLiteral(r.name)},
              ${sqlLiteral(r.normalized_name)},
              ${sqlLiteral(op.aisheCode)},
              ${sqlLiteral(r.institution_category)},
              ${sqlLiteral(r.institution_type)},
              ${sqlLiteral(r.management_type)},
              ${sqlLiteral(r.state)},
              ${sqlLiteral(r.district)},
              ${sqlLiteral(r.city)},
              ${sqlLiteral(r.pin_code)},
              ${sqlLiteral(r.university_name)},
              ${sqlLiteral(r.university_aishe_code)},
              ${sqlLiteral(r.university_type)},
              ${sqlLiteral(r.website_url)},
              ${sqlLiteral(r.establishment_year)},
              ${sqlLiteral(r.location_type)},
              ${sqlLiteral(r.acronym_candidates)},
              ARRAY[]::text[],
              ${sqlLiteral(r.source_name ?? "AISHE")},
              ${sqlLiteral(r.source_export_date)}::date,
              ${sqlLiteral(srcId)},
              now(),
              false,
              false,
              false,
              ARRAY[]::text[]
            )
            RETURNING id, aishe_code, name, normalized_name, state, district, university_name, university_aishe_code
          )
          INSERT INTO institution_import.import_changes (run_id, college_id, aishe_code, action, before_state, after_state)
          SELECT ${sqlLiteral(runId)}::uuid, id, aishe_code, 'insert', NULL, row_to_json(ins)::jsonb FROM ins;\n`
        );
      }
    }

    // Updates — NEVER overwrite id, is_partner, is_active, is_manually_curated, allowed_email_domains, verified_aliases.
    for (const op of updates) {
      const r = op.row;
      const ex = op.existing!;
      const setClauses: string[] = [];
      const beforeState: Record<string, unknown> = {};
      const afterState: Record<string, unknown> = {};
      for (const [field, diff] of Object.entries(op.changedFields ?? {})) {
        setClauses.push(`${field} = ${sqlLiteral(diff.after)}`);
        beforeState[field] = diff.before;
        afterState[field] = diff.after;
      }
      setClauses.push(`source_export_date = ${sqlLiteral(r.source_export_date)}::date`);
      setClauses.push(`last_imported_at = now()`);

      fs.writeSync(
        fd,
        `UPDATE public.colleges
         SET ${setClauses.join(", ")}
         WHERE id = ${sqlLiteral(ex.id)}::uuid
           AND is_manually_curated = false
           AND is_partner = false;
         INSERT INTO institution_import.import_changes (run_id, college_id, aishe_code, action, before_state, after_state)
         VALUES (${sqlLiteral(runId)}::uuid, ${sqlLiteral(ex.id)}::uuid, ${sqlLiteral(op.aisheCode)}, 'update', ${sqlLiteral(beforeState)}::jsonb, ${sqlLiteral(afterState)}::jsonb);\n`
      );
    }

    for (const op of conflicts) {
      fs.writeSync(
        fd,
        `INSERT INTO institution_import.import_conflicts (run_id, aishe_code, conflict_type, details)
         VALUES (${sqlLiteral(runId)}::uuid, ${sqlLiteral(op.aisheCode)}, ${sqlLiteral(op.reason ?? "conflict")}, ${sqlLiteral({ source_row_number: op.row.source_row_number })}::jsonb);\n`
      );
    }

    fs.writeSync(
      fd,
      `UPDATE institution_import.import_runs
       SET status = 'completed',
           completed_at = now(),
           duration_ms = (EXTRACT(EPOCH FROM (now() - started_at)) * 1000)::int,
           inserted_records = ${inserts.length},
           updated_records = ${updates.length},
           unchanged_records = ${summary.unchanged},
           protected_records = ${summary.protectedRecords}
       WHERE run_id = ${sqlLiteral(runId)}::uuid;
       COMMIT;\n`
    );
    fs.closeSync(fd);
    fd = null;

    await execSqlFile(opts.databaseUrl, tmpFile, 600_000);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unknown import failure";
    await execSql(
      opts.databaseUrl,
      `UPDATE institution_import.import_runs
       SET status = 'failed', completed_at = now(), error_summary = ${sqlLiteral(msg.slice(0, 1000))}
       WHERE run_id = ${sqlLiteral(runId)}::uuid;`
    ).catch(() => undefined);
    throw err;
  } finally {
    if (fd !== null) fs.closeSync(fd);
    removeTempFile(tmpFile);
  }

  return {
    runId,
    mode: "import",
    summary,
    durationMs: Date.now() - start,
    ops,
  };
}
