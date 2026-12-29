export type InstitutionCategory = "college" | "university" | "standalone";

export type EligibilityStatus =
  | "eligible"
  | "requires_review"
  | "quarantined"
  | "duplicate_conflict";

export type PlanAction =
  | "insert_candidate"
  | "update_candidate"
  | "unchanged"
  | "protected_existing_record"
  | "duplicate_conflict";

export interface RawInstitutionRow {
  aishe_code: string | null;
  name: string | null;
  normalized_name: string | null;
  institution_category: string | null;
  institution_type: string | null;
  management_type: string | null;
  state: string | null;
  district: string | null;
  city: string | null;
  pin_code: string | null;
  university_name: string | null;
  university_aishe_code: string | null;
  university_type: string | null;
  website_url: string | null;
  establishment_year: number | null;
  location_type: string | null;
  acronym_candidates: string[];
  verified_aliases: string[];
  source_name: string | null;
  source_file: string | null;
  source_row_number: number;
  source_export_date: string | null;
  validation_status: string | null;
  validation_issues: string[];
}

export interface ClassifiedRecord {
  row: RawInstitutionRow;
  status: EligibilityStatus;
  reasons: string[];
}

export interface ExistingCollegeSnapshot {
  id: string;
  aishe_code: string;
  name: string;
  normalized_name: string;
  institution_category: InstitutionCategory;
  institution_type: string | null;
  management_type: string | null;
  state: string;
  district: string;
  city: string | null;
  pin_code: string | null;
  university_name: string | null;
  university_aishe_code: string | null;
  university_type: string | null;
  website_url: string | null;
  establishment_year: number | null;
  location_type: string | null;
  is_partner: boolean;
  is_active: boolean;
  is_manually_curated: boolean;
  allowed_email_domains: string[];
  source_export_date: string | null;
  acronym_candidates: string[];
  verified_aliases: string[];
  updated_at: string;
}

export interface PlannedOperation {
  action: PlanAction;
  aisheCode: string;
  row: RawInstitutionRow;
  existing?: ExistingCollegeSnapshot;
  changedFields?: Record<string, { before: unknown; after: unknown }>;
  reason?: string;
}

export interface ValidationReport {
  inputPath: string;
  sha256: string;
  manifestMatched: boolean | null;
  sourceExportDate: string | null;
  totalRows: number;
  eligibleCount: number;
  requiresReviewCount: number;
  quarantinedCount: number;
  duplicateConflictCount: number;
  reviewOverlapWithValidated: number;
  reviewOverlapWithQuarantined: number;
  categoryCounts: Record<string, number>;
  errors: Array<{ row: number; aisheCode: string | null; reason: string }>;
}

export interface ImportPlanSummary {
  totalEligible: number;
  insertCandidates: number;
  updateCandidates: number;
  unchanged: number;
  protectedRecords: number;
  conflicts: number;
}
