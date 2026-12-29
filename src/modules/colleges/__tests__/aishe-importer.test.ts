import { describe, expect, it } from "vitest";
import { assertLocalTestDatabaseUrl, redactSecrets } from "../../../../scripts/aishe/config";
import { sqlLiteral } from "../../../../scripts/aishe/db";
import { normalizeExportDateToIso, parseInstitutionsCsv, parsePgArray } from "../../../../scripts/aishe/parser";
import { planOperations } from "../../../../scripts/aishe/planner";
import { buildValidationReport, classifyRecords } from "../../../../scripts/aishe/validator";
import type { ExistingCollegeSnapshot, RawInstitutionRow } from "../../../../scripts/aishe/types";

const SAMPLE_HEADER =
  "aishe_code,name,normalized_name,institution_category,institution_type,management_type,state,district,city,pin_code,university_name,university_aishe_code,university_type,website_url,establishment_year,location_type,acronym_candidates,verified_aliases,source_name,source_file,source_row_number,source_export_date,validation_status,validation_issues";

function makeRow(overrides: Partial<RawInstitutionRow> = {}): RawInstitutionRow {
  return {
    aishe_code: "C-46076",
    name: "Moradabad Institute of Technology",
    normalized_name: "moradabad institute of technology",
    institution_category: "college",
    institution_type: "Affiliated College",
    management_type: "Private Un-Aided",
    state: "Uttar Pradesh",
    district: "Moradabad",
    city: null,
    pin_code: null,
    university_name: "AKTU",
    university_aishe_code: "U-0549",
    university_type: "State Public University",
    website_url: "https://www.mitmoradabad.edu.in",
    establishment_year: 1996,
    location_type: "Urban",
    acronym_candidates: ["MIT"],
    verified_aliases: [],
    source_name: "AISHE",
    source_file: "College-ALL COLLEGE.xlsx",
    source_row_number: 4,
    source_export_date: "2026-12-27",
    validation_status: "validated",
    validation_issues: [],
    ...overrides,
  };
}

function makeExisting(overrides: Partial<ExistingCollegeSnapshot> = {}): ExistingCollegeSnapshot {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    aishe_code: "C-46076",
    name: "Moradabad Institute of Technology",
    normalized_name: "moradabad institute of technology",
    institution_category: "college",
    institution_type: "Affiliated College",
    management_type: "Private Un-Aided",
    state: "Uttar Pradesh",
    district: "Moradabad",
    city: null,
    pin_code: null,
    university_name: "AKTU",
    university_aishe_code: "U-0549",
    university_type: "State Public University",
    website_url: "https://www.mitmoradabad.edu.in",
    establishment_year: 1996,
    location_type: "Urban",
    is_partner: false,
    is_active: false,
    is_manually_curated: false,
    allowed_email_domains: [],
    source_export_date: "2026-12-27",
    acronym_candidates: ["MIT"],
    verified_aliases: [],
    updated_at: "2026-12-27T00:00:00Z",
    ...overrides,
  };
}

describe("Phase 04 AISHE importer core logic", () => {
  it("parses PG arrays, dates, and quoted CSV rows", () => {
    expect(parsePgArray("{}")).toEqual([]);
    expect(parsePgArray('{"MIT","MIT, Moradabad"}')).toEqual(["MIT", "MIT, Moradabad"]);
    expect(normalizeExportDateToIso("27-12-2026")).toBe("2026-12-27");
    const csv = `${SAMPLE_HEADER}\nC-1,"College, One","college, one",college,Affiliated,Private,UP,Moradabad,,,AKTU,U-0549,State,https://x.in,2000,Urban,{CO},{},AISHE,f.xlsx,4,27-12-2026,validated,{}`;
    const parsed = parseInstitutionsCsv(csv);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.name).toBe("College, One");
    expect(parsed[0]?.source_export_date).toBe("2026-12-27");
  });

  it("rejects malformed CSV and missing required headers", () => {
    expect(() => parseInstitutionsCsv("bad_header\n1")).toThrow("Missing required CSV header");
    expect(() => parseInstitutionsCsv(`${SAMPLE_HEADER}\n"unterminated`)).toThrow("unterminated");
  });

  it("classifies eligible, manual review, quarantine, and duplicate conflict rows accurately", () => {
    const rows = [
      makeRow({ aishe_code: "C-1" }),
      makeRow({ aishe_code: "C-2", validation_issues: ["missing_university_affiliation_code"] }),
      makeRow({ aishe_code: "S-3", institution_category: "standalone", district: null, university_name: null }),
      makeRow({ aishe_code: "C-4" }),
      makeRow({ aishe_code: "C-4" }),
      makeRow({ aishe_code: "U-5", institution_category: "college" }),
    ];
    const classified = classifyRecords(rows, new Set(["C-2"]));
    const report = buildValidationReport("in.csv", "ABC", true, classified, new Set(["C-2"]));
    expect(report.eligibleCount).toBe(1);
    expect(report.requiresReviewCount).toBe(1);
    expect(report.quarantinedCount).toBe(2);
    expect(report.duplicateConflictCount).toBe(2);
  });

  it("plans insert, unchanged, incremental update, null-overwrite protection, protected records, and conflicts", () => {
    const existing = new Map<string, ExistingCollegeSnapshot>([
      ["C-UNCHANGED", makeExisting({ aishe_code: "C-UNCHANGED" })],
      ["C-UPDATE", makeExisting({ aishe_code: "C-UPDATE", website_url: "https://old.edu.in" })],
      ["C-NULLKEEP", makeExisting({ aishe_code: "C-NULLKEEP", website_url: "https://keep.edu.in" })],
      ["C-PARTNER", makeExisting({ aishe_code: "C-PARTNER", is_partner: true })],
      ["C-CURATED", makeExisting({ aishe_code: "C-CURATED", is_manually_curated: true })],
      ["C-CATCONF", makeExisting({ aishe_code: "C-CATCONF", institution_category: "university" })],
      ["C-OLDER", makeExisting({ aishe_code: "C-OLDER", source_export_date: "2027-01-01" })],
    ]);

    const { summary, ops } = planOperations(
      [
        makeRow({ aishe_code: "C-NEW" }),
        makeRow({ aishe_code: "C-UNCHANGED" }),
        makeRow({ aishe_code: "C-UPDATE", website_url: "https://new.edu.in" }),
        makeRow({ aishe_code: "C-NULLKEEP", website_url: null }),
        makeRow({ aishe_code: "C-PARTNER", name: "Overwrite Attempt" }),
        makeRow({ aishe_code: "C-CURATED", name: "Overwrite Attempt" }),
        makeRow({ aishe_code: "C-CATCONF", institution_category: "college" }),
        makeRow({ aishe_code: "C-OLDER", source_export_date: "2026-12-27" }),
      ],
      existing
    );

    expect(summary).toEqual({
      totalEligible: 8,
      insertCandidates: 1,
      updateCandidates: 1,
      unchanged: 2,
      protectedRecords: 2,
      conflicts: 2,
    });
    expect(ops.find((o) => o.aisheCode === "C-NULLKEEP")?.action).toBe("unchanged");
  });

  it("enforces local-only database URL guard and redacts secrets", () => {
    expect(assertLocalTestDatabaseUrl("postgresql://postgres@127.0.0.1:55432/nexorium_ci_test")).toContain("127.0.0.1");
    expect(() => assertLocalTestDatabaseUrl("postgresql://user:pass@db.supabase.co:5432/postgres")).toThrow();
    expect(() => assertLocalTestDatabaseUrl("postgresql://postgres@127.0.0.1:5432/prod_db")).toThrow();
    expect(redactSecrets("postgresql://admin:secret@host/db Bearer abc123")).not.toContain("secret");
    expect(redactSecrets("Bearer abc123")).toBe("Bearer [REDACTED]");
  });

  it("safely escapes apostrophes, unicode, newlines, and strips NUL bytes in sqlLiteral", () => {
    expect(sqlLiteral("St. Xavier's\0 College\nजयपुर")).toBe("'St. Xavier''s College\nजयपुर'");
    expect(sqlLiteral(["MIT", "O'Brien's\0"])).toBe("ARRAY['MIT','O''Brien''s']::text[]");
    expect(sqlLiteral(null)).toBe("NULL");
    expect(sqlLiteral(true)).toBe("true");
  });
});
