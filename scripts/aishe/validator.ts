import type { ClassifiedRecord, RawInstitutionRow, ValidationReport } from "./types";

const AISHE_BY_CATEGORY: Record<string, RegExp> = {
  college: /^C-[0-9]+$/,
  university: /^U-[0-9]+$/,
  standalone: /^S-[0-9]+$/,
};

export function classifyRecords(
  rows: RawInstitutionRow[],
  manualReviewCodes: ReadonlySet<string>
): ClassifiedRecord[] {
  const codeCounts = new Map<string, number>();
  for (const r of rows) {
    if (r.aishe_code) {
      const k = r.aishe_code.toUpperCase();
      codeCounts.set(k, (codeCounts.get(k) ?? 0) + 1);
    }
  }

  return rows.map((row): ClassifiedRecord => {
    const reasons: string[] = [];
    const code = row.aishe_code?.toUpperCase() ?? null;
    const cat = row.institution_category;

    if (!code) reasons.push("missing_aishe_code");
    if (!row.name) reasons.push("missing_name");
    if (!row.normalized_name) reasons.push("missing_normalized_name");
    if (!row.state) reasons.push("missing_state");
    if (!row.district) reasons.push("missing_district");
    if (!cat || !(cat in AISHE_BY_CATEGORY)) {
      reasons.push("invalid_institution_category");
    } else if (code && !AISHE_BY_CATEGORY[cat]!.test(code)) {
      reasons.push("aishe_prefix_category_mismatch");
    }
    if (
      row.establishment_year !== null &&
      (row.establishment_year < 1500 || row.establishment_year > 2100)
    ) {
      reasons.push("invalid_establishment_year");
    }

    if (row.validation_status === "quarantined" || reasons.length > 0) {
      return { row, status: "quarantined", reasons };
    }

    if (code && (codeCounts.get(code) ?? 0) > 1) {
      return { row, status: "duplicate_conflict", reasons: ["duplicate_aishe_code_in_batch"] };
    }

    if (code && manualReviewCodes.has(code)) {
      return {
        row,
        status: "requires_review",
        reasons: row.validation_issues.length > 0 ? row.validation_issues : ["flagged_manual_review"],
      };
    }

    return { row, status: "eligible", reasons: [] };
  });
}

export function buildValidationReport(
  inputPath: string,
  sha256: string,
  manifestMatched: boolean | null,
  classified: ClassifiedRecord[],
  manualReviewCodes: ReadonlySet<string>
): ValidationReport {
  const categoryCounts: Record<string, number> = {};
  let eligibleCount = 0;
  let requiresReviewCount = 0;
  let quarantinedCount = 0;
  let duplicateConflictCount = 0;
  let reviewOverlapWithValidated = 0;
  let reviewOverlapWithQuarantined = 0;
  let sourceExportDate: string | null = null;
  const errors: ValidationReport["errors"] = [];

  for (const item of classified) {
    const cat = item.row.institution_category ?? "unknown";
    categoryCounts[cat] = (categoryCounts[cat] ?? 0) + 1;
    if (!sourceExportDate && item.row.source_export_date) {
      sourceExportDate = item.row.source_export_date;
    }

    const code = item.row.aishe_code?.toUpperCase() ?? "";
    if (code && manualReviewCodes.has(code)) {
      if (item.row.validation_status === "validated") reviewOverlapWithValidated++;
      if (item.row.validation_status === "quarantined") reviewOverlapWithQuarantined++;
    }

    if (item.status === "eligible") eligibleCount++;
    else if (item.status === "requires_review") requiresReviewCount++;
    else if (item.status === "duplicate_conflict") {
      duplicateConflictCount++;
      errors.push({
        row: item.row.source_row_number,
        aisheCode: item.row.aishe_code,
        reason: item.reasons.join(","),
      });
    } else {
      quarantinedCount++;
      errors.push({
        row: item.row.source_row_number,
        aisheCode: item.row.aishe_code,
        reason: item.reasons.join(","),
      });
    }
  }

  return {
    inputPath,
    sha256,
    manifestMatched,
    sourceExportDate,
    totalRows: classified.length,
    eligibleCount,
    requiresReviewCount,
    quarantinedCount,
    duplicateConflictCount,
    reviewOverlapWithValidated,
    reviewOverlapWithQuarantined,
    categoryCounts,
    errors: errors.slice(0, 100),
  };
}
