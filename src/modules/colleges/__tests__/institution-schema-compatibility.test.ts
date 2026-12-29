import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { CollegeDTO } from "@/modules/colleges/types/colleges.types";

const MIGRATION_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/20261227000003_phase03_institution_schema_upgrade.sql"
);
const REPO_PATH = path.resolve(
  process.cwd(),
  "src/modules/colleges/repositories/colleges.repository.ts"
);

describe("Phase 03 institution schema compatibility", () => {
  it("allows null universityName for standalone institutions in CollegeDTO", () => {
    const standalone: CollegeDTO = {
      id: "00000000-0000-4000-8000-000000000001",
      name: "Example Polytechnic Institute",
      normalizedName: "example polytechnic institute",
      aisheCode: "S-99999",
      universityName: null,
      state: "Uttar Pradesh",
      district: "Moradabad",
      city: null,
      isPartner: false,
      allowedEmailDomains: [],
      isActive: true,
      institutionCategory: "standalone",
      institutionType: "Technical/Polytechnic",
      managementType: "State Government",
      universityAisheCode: null,
      websiteUrl: null,
      establishmentYear: 2010,
    };

    expect(standalone.universityName).toBeNull();
    expect(standalone.institutionCategory).toBe("standalone");
    expect(standalone.isPartner).toBe(false);
    expect(standalone.allowedEmailDomains).toEqual([]);
  });

  it("keeps internal import/curation metadata out of PUBLIC_COLLEGE_COLUMNS", () => {
    const repoSource = fs.readFileSync(REPO_PATH, "utf8");
    const match = repoSource.match(/const PUBLIC_COLLEGE_COLUMNS =\s*"([^"]+)"/);
    expect(match).not.toBeNull();
    const cols = (match?.[1] ?? "").split(",").map((c) => c.trim());
    for (const internalCol of [
      "source_name",
      "source_export_date",
      "source_record_identifier",
      "last_imported_at",
      "is_manually_curated",
      "acronym_candidates",
      "verified_aliases",
      "allowed_email_domains",
    ]) {
      expect(cols).not.toContain(internalCol);
    }
    // Internal server-side lookups use a separate projection that explicitly
    // appends the private partner email-domain allowlist.
    expect(repoSource).toContain("const INTERNAL_COLLEGE_COLUMNS");
    expect(repoSource).toContain("${PUBLIC_COLLEGE_COLUMNS},allowed_email_domains");
    expect(repoSource).not.toContain('.from("colleges")\n      .select("*"');
  });

  it("defines additive migration with nullable university_name, pg_trgm, and integrity constraints", () => {
    const sql = fs.readFileSync(MIGRATION_PATH, "utf8");
    expect(sql).toContain("CREATE EXTENSION IF NOT EXISTS pg_trgm");
    expect(sql).toContain("ALTER COLUMN university_name DROP NOT NULL");
    expect(sql).toContain("chk_colleges_name_non_empty");
    expect(sql).toContain("chk_colleges_category");
    expect(sql).toContain("chk_colleges_establishment_year");
    expect(sql).toContain("chk_colleges_aishe_code_non_empty");
    expect(sql).toContain("is_manually_curated");
    expect(sql).toContain("idx_colleges_normalized_name_trgm");
    expect(sql).toContain("idx_colleges_university_name_trgm");
    expect(sql).toContain("idx_colleges_aishe_code_lower");
    expect(sql).toContain("idx_colleges_category_active");
    expect(sql).not.toMatch(/DROP TABLE/i);
    expect(sql).not.toMatch(/DISABLE ROW LEVEL SECURITY/i);
  });
});
