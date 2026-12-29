import type {
  ExistingCollegeSnapshot,
  ImportPlanSummary,
  PlannedOperation,
  RawInstitutionRow,
} from "./types";

const SOURCE_MANAGED_FIELDS = [
  "name",
  "normalized_name",
  "institution_type",
  "management_type",
  "state",
  "district",
  "university_name",
  "university_aishe_code",
  "university_type",
  "website_url",
  "establishment_year",
  "location_type",
] as const;

export function planOperations(
  eligibleRows: RawInstitutionRow[],
  existingByAishe: ReadonlyMap<string, ExistingCollegeSnapshot>
): { ops: PlannedOperation[]; summary: ImportPlanSummary } {
  const ops: PlannedOperation[] = [];
  const summary: ImportPlanSummary = {
    totalEligible: eligibleRows.length,
    insertCandidates: 0,
    updateCandidates: 0,
    unchanged: 0,
    protectedRecords: 0,
    conflicts: 0,
  };

  for (const row of eligibleRows) {
    const code = row.aishe_code!.toUpperCase();
    const existing = existingByAishe.get(code);

    if (!existing) {
      summary.insertCandidates++;
      ops.push({ action: "insert_candidate", aisheCode: code, row });
      continue;
    }

    // Protect manually curated or partner records from automatic overwrites.
    if (existing.is_manually_curated || existing.is_partner) {
      summary.protectedRecords++;
      ops.push({
        action: "protected_existing_record",
        aisheCode: code,
        row,
        existing,
        reason: existing.is_partner ? "existing_partner" : "manually_curated",
      });
      continue;
    }

    // Reject conflicting institution category reuse for same AISHE code.
    if (row.institution_category && existing.institution_category !== row.institution_category) {
      summary.conflicts++;
      ops.push({
        action: "duplicate_conflict",
        aisheCode: code,
        row,
        existing,
        reason: `category_conflict:${existing.institution_category}->${row.institution_category}`,
      });
      continue;
    }

    // Reject older dataset overwriting newer imported data.
    if (
      existing.source_export_date &&
      row.source_export_date &&
      row.source_export_date < existing.source_export_date
    ) {
      summary.conflicts++;
      ops.push({
        action: "duplicate_conflict",
        aisheCode: code,
        row,
        existing,
        reason: `older_dataset:${row.source_export_date}<${existing.source_export_date}`,
      });
      continue;
    }

    // Compute source-managed field diff while NEVER overwriting existing non-null with source null.
    const changedFields: Record<string, { before: unknown; after: unknown }> = {};
    for (const field of SOURCE_MANAGED_FIELDS) {
      const incomingVal = row[field];
      const existingVal = existing[field];
      if (incomingVal === null || incomingVal === undefined) {
        continue; // Never erase existing valid data with null
      }
      if (incomingVal !== existingVal) {
        changedFields[field] = { before: existingVal, after: incomingVal };
      }
    }

    if (Object.keys(changedFields).length === 0) {
      summary.unchanged++;
      ops.push({ action: "unchanged", aisheCode: code, row, existing });
    } else {
      summary.updateCandidates++;
      ops.push({
        action: "update_candidate",
        aisheCode: code,
        row,
        existing,
        changedFields,
      });
    }
  }

  return { ops, summary };
}
