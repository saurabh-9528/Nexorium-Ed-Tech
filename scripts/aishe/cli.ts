import fs from "node:fs";
import { parseCliArgs, redactSecrets } from "./config";
import { execSql } from "./db";
import { executeImport } from "./importer";
import { computeSha256, loadReviewCodes, parseInstitutionsCsv, verifyManifest } from "./parser";
import { rollbackRun } from "./rollback";
import { buildValidationReport, classifyRecords } from "./validator";

async function main() {
  const { command, flags } = parseCliArgs(process.argv.slice(2));
  const inputPath = typeof flags.input === "string" ? flags.input : "";
  const manifestPath = typeof flags.manifest === "string" ? flags.manifest : undefined;
  const reviewFile = typeof flags["review-file"] === "string" ? flags["review-file"] : undefined;
  const dbUrl = process.env.NEXORIUM_TEST_DATABASE_URL;

  if (command === "validate" || command === "dry-run" || command === "import") {
    if (!inputPath || !fs.existsSync(inputPath)) {
      throw new Error("Provide an existing --input CSV path.");
    }
    const sha256 = computeSha256(inputPath);
    const manifestMatched = verifyManifest(inputPath, sha256, manifestPath);
    if (manifestMatched === false) {
      throw new Error(`SHA-256 checksum mismatch for ${inputPath}`);
    }
    const rows = parseInstitutionsCsv(fs.readFileSync(inputPath, "utf8"));
    const reviewCodes = loadReviewCodes(reviewFile);
    const classified = classifyRecords(rows, reviewCodes);
    const report = buildValidationReport(inputPath, sha256, manifestMatched, classified, reviewCodes);

    if (command === "validate") {
      process.stdout.write(JSON.stringify(report, null, 2) + "\n");
      return;
    }

    const eligibleRows = classified.filter((c) => c.status === "eligible").map((c) => c.row);
    const isDryRun = command === "dry-run" || flags["dry-run"] === true || flags.execute !== true;
    if (!dbUrl) {
      process.stdout.write(JSON.stringify({ mode: "dry_run_offline", validation: report }, null, 2) + "\n");
      return;
    }
    const result = await executeImport({
      databaseUrl: dbUrl,
      datasetChecksum: sha256,
      datasetSource: "AISHE (Ministry of Education, Government of India)",
      sourceExportDate: report.sourceExportDate ?? "2026-12-27",
      eligibleRows,
      totalRows: report.totalRows,
      reviewCount: report.requiresReviewCount,
      rejectedCount: report.quarantinedCount + report.duplicateConflictCount,
      batchSize: typeof flags["batch-size"] === "string" ? Number.parseInt(flags["batch-size"], 10) : 500,
      dryRun: isDryRun,
    });
    process.stdout.write(JSON.stringify({ validation: report, import: { runId: result.runId, mode: result.mode, summary: result.summary, durationMs: result.durationMs } }, null, 2) + "\n");
    return;
  }

  if (command === "history") {
    if (!dbUrl) throw new Error("NEXORIUM_TEST_DATABASE_URL required.");
    const out = await execSql(dbUrl, "SELECT coalesce(json_agg(r), '[]'::json)::text FROM (SELECT run_id, import_mode, status, rollback_status, total_records, eligible_records, inserted_records, updated_records, unchanged_records, protected_records, duration_ms, started_at FROM institution_import.import_runs ORDER BY started_at DESC LIMIT 20) r;");
    process.stdout.write(out + "\n");
    return;
  }

  if (command === "verify") {
    if (!dbUrl) throw new Error("NEXORIUM_TEST_DATABASE_URL required.");
    const out = await execSql(dbUrl, "SELECT json_build_object('total', (SELECT count(*) FROM public.colleges), 'partners', (SELECT count(*) FROM public.colleges WHERE is_partner = true), 'active', (SELECT count(*) FROM public.colleges WHERE is_active = true), 'curated', (SELECT count(*) FROM public.colleges WHERE is_manually_curated = true))::text;");
    process.stdout.write(out + "\n");
    return;
  }

  if (command === "rollback") {
    if (!dbUrl) throw new Error("NEXORIUM_TEST_DATABASE_URL required.");
    const runId = typeof flags["run-id"] === "string" ? flags["run-id"] : "";
    if (!runId) throw new Error("--run-id is required for rollback.");
    const dryRun = flags.execute !== true || flags["dry-run"] === true;
    const res = await rollbackRun(dbUrl, runId, dryRun);
    process.stdout.write(JSON.stringify(res, null, 2) + "\n");
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((err) => {
  console.error(redactSecrets(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
