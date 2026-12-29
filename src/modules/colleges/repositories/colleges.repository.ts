import "server-only";
import { ApiError } from "@/shared/lib/api-response";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  ApprovedStudentRosterEntry,
  CollegeAdditionRequestDTO,
  CollegeDTO,
  CollegeRequestStatus,
  InstitutionCategory,
} from "@/modules/colleges/types/colleges.types";
import type { SearchCollegesQuery } from "@/modules/colleges/schemas/colleges.schema";

export function normalizeCollegeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function normalizeSearchQuery(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Explicit public column projection so internal import/curation metadata and
// private partner email-domain allowlists are never exposed via public college
// directory API responses.
const PUBLIC_COLLEGE_COLUMNS =
  "id,name,normalized_name,aishe_code,university_name,state,district,city,is_partner,is_active,institution_category,institution_type,management_type,university_aishe_code,website_url,establishment_year" as const;

// Internal server-side projection for callers that need partner domain
// allowlists (e.g. student onboarding domain verification). Never return this
// projection directly from a public API response.
const INTERNAL_COLLEGE_COLUMNS = `${PUBLIC_COLLEGE_COLUMNS},allowed_email_domains` as const;

function mapCollegeRow(row: Record<string, unknown>): CollegeDTO {
  const category = row.institution_category;
  const dto: CollegeDTO = {
    id: row.id as string,
    name: row.name as string,
    normalizedName: row.normalized_name as string,
    aisheCode: (row.aishe_code as string | null) ?? null,
    universityName: (row.university_name as string | null) ?? null,
    state: row.state as string,
    district: row.district as string,
    city: (row.city as string | null) ?? null,
    isPartner: Boolean(row.is_partner),
    allowedEmailDomains: (row.allowed_email_domains as string[]) ?? [],
    isActive: Boolean(row.is_active),
  };
  if (category === "college" || category === "university" || category === "standalone") {
    dto.institutionCategory = category as InstitutionCategory;
  }
  if ("institution_type" in row) {
    dto.institutionType = (row.institution_type as string | null) ?? null;
  }
  if ("management_type" in row) {
    dto.managementType = (row.management_type as string | null) ?? null;
  }
  if ("university_aishe_code" in row) {
    dto.universityAisheCode = (row.university_aishe_code as string | null) ?? null;
  }
  if ("website_url" in row) {
    dto.websiteUrl = (row.website_url as string | null) ?? null;
  }
  if ("establishment_year" in row) {
    dto.establishmentYear =
      typeof row.establishment_year === "number" ? row.establishment_year : null;
  }
  return dto;
}

function mapRequestRow(row: Record<string, unknown>): CollegeAdditionRequestDTO {
  return {
    id: row.id as string,
    requestedBy: row.requested_by as string,
    proposedName: row.proposed_name as string,
    universityName: row.university_name as string,
    state: row.state as string,
    district: row.district as string,
    websiteUrl: (row.website_url as string | null) ?? null,
    aisheCode: (row.aishe_code as string | null) ?? null,
    status: row.status as CollegeRequestStatus,
    resolvedCollegeId: (row.resolved_college_id as string | null) ?? null,
    reviewedBy: (row.reviewed_by as string | null) ?? null,
    reviewerNotes: (row.reviewer_notes as string | null) ?? null,
    rejectionReason: (row.rejection_reason as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export interface CollegesRepository {
  searchColleges(
    filters: SearchCollegesQuery
  ): Promise<{ items: CollegeDTO[]; total: number }>;
  getCollegeById(collegeId: string): Promise<CollegeDTO | null>;
  findMatchingCollege(
    normalizedName: string,
    state: string,
    district: string
  ): Promise<CollegeDTO | null>;
  findPendingRequestDuplicate(
    proposedName: string,
    state: string,
    district: string
  ): Promise<CollegeAdditionRequestDTO | null>;
  createAdditionRequest(input: {
    requestedBy: string;
    proposedName: string;
    universityName: string;
    state: string;
    district: string;
    websiteUrl: string | null;
    aisheCode: string | null;
  }): Promise<CollegeAdditionRequestDTO>;
  listAdditionRequests(
    status?: CollegeRequestStatus,
    page?: number,
    limit?: number
  ): Promise<{ items: CollegeAdditionRequestDTO[]; total: number }>;
  getAdditionRequestById(requestId: string): Promise<CollegeAdditionRequestDTO | null>;
  createCollege(input: {
    name: string;
    universityName: string;
    state: string;
    district: string;
    aisheCode: string | null;
    isPartner: boolean;
    allowedEmailDomains: string[];
  }): Promise<CollegeDTO>;
  updateAdditionRequestStatus(
    requestId: string,
    fields: {
      status: CollegeRequestStatus;
      resolvedCollegeId?: string | null;
      reviewedBy: string;
      reviewerNotes?: string | null;
      rejectionReason?: string | null;
    }
  ): Promise<CollegeAdditionRequestDTO>;
  approveAdditionRequestAtomic?(params: {
    requestId: string;
    reviewedBy: string;
    isPartner: boolean;
    emailDomain?: string | null;
    reviewerNotes?: string | null;
  }): Promise<
    | { outcome: "approved"; request: CollegeAdditionRequestDTO; collegeId: string; reusedExisting: boolean }
    | { outcome: "not_found" }
    | { outcome: "already_processed"; currentStatus: string }
  >;
  upsertApprovedStudents(
    collegeId: string,
    entries: ApprovedStudentRosterEntry[]
  ): Promise<number>;
}

export class SupabaseCollegesRepository implements CollegesRepository {
  async searchColleges(
    filters: SearchCollegesQuery
  ): Promise<{ items: CollegeDTO[]; total: number }> {
    const admin = getSupabaseAdminClient();
    const offset = (filters.page - 1) * filters.limit;

    const rpcParams = {
      p_q: filters.q?.trim() || null,
      p_state: filters.state?.trim() || null,
      p_district: filters.district?.trim() || null,
      p_city: filters.city?.trim() || null,
      p_category: filters.institutionCategory ?? null,
      p_institution_type: filters.institutionType?.trim() || null,
      p_management_type: filters.managementType?.trim() || null,
      p_university_name: filters.universityName?.trim() || null,
      p_is_partner: filters.isPartner ?? null,
      p_limit: filters.limit,
      p_offset: offset,
    };
    const { data: rpcData, error: rpcError } = await admin.rpc(
      "search_colleges_ranked",
      rpcParams
    );

    if (!rpcError && Array.isArray(rpcData)) {
      let total =
        rpcData.length > 0
          ? Number((rpcData[0] as Record<string, unknown>).total_count ?? rpcData.length)
          : 0;
      // The RPC computes total_count as a window over the paginated result set,
      // so an offset past the last row returns zero rows and loses the total.
      // Re-query the first page (limit 1) only in that edge case to preserve
      // accurate pagination metadata.
      if (rpcData.length === 0 && offset > 0) {
        const { data: countData, error: countError } = await admin.rpc(
          "search_colleges_ranked",
          { ...rpcParams, p_limit: 1, p_offset: 0 }
        );
        if (!countError && Array.isArray(countData) && countData.length > 0) {
          total = Number(
            (countData[0] as Record<string, unknown>).total_count ?? 0
          );
        }
      }
      const items = rpcData.map((r) => {
        const mapped = mapCollegeRow(r as Record<string, unknown>);
        // Never expose private email domains via public search responses
        mapped.allowedEmailDomains = [];
        return mapped;
      });
      return { items, total };
    }

    // Fallback for environments where migration 27 has not yet been applied
    const from = offset;
    const to = from + filters.limit - 1;
    let query = admin
      .from("colleges")
      .select(PUBLIC_COLLEGE_COLUMNS, { count: "exact" })
      .eq("is_active", true);

    if (filters.state) query = query.ilike("state", filters.state);
    if (filters.district) query = query.ilike("district", filters.district);
    if (filters.city) query = query.ilike("city", filters.city);
    if (filters.institutionCategory) {
      query = query.eq("institution_category", filters.institutionCategory);
    }
    if (filters.institutionType) {
      query = query.ilike("institution_type", filters.institutionType);
    }
    if (filters.managementType) {
      query = query.ilike("management_type", filters.managementType);
    }
    if (filters.universityName) {
      query = query.ilike("university_name", `%${filters.universityName}%`);
    }
    if (filters.isPartner !== undefined) {
      query = query.eq("is_partner", filters.isPartner);
    }
    if (filters.q) {
      // Sanitize both terms before interpolating into a PostgREST `.or()` filter
      // expression: normalizeSearchQuery strips all filter-syntax characters
      // (commas, parentheses, wildcards, dots), and the AISHE code branch is
      // restricted to alphanumerics and hyphens.
      const norm = normalizeSearchQuery(filters.q);
      const code = filters.q.trim().replace(/[^A-Za-z0-9-]/g, "");
      const conditions: string[] = [];
      if (norm.length > 0) {
        conditions.push(`normalized_name.ilike.%${norm}%`);
      }
      if (code.length > 0) {
        conditions.push(`aishe_code.ilike.%${code}%`);
      }
      if (conditions.length > 0) {
        query = query.or(conditions.join(","));
      }
    }

    const { data, count, error } = await query
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to);

    if (error) {
      throw new Error(`Failed to search colleges: ${error.message}`);
    }

    return {
      items: (data ?? []).map((r) => {
        const mapped = mapCollegeRow(r as Record<string, unknown>);
        mapped.allowedEmailDomains = [];
        return mapped;
      }),
      total: count ?? 0,
    };
  }

  async getCollegeById(collegeId: string): Promise<CollegeDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("colleges")
      .select(INTERNAL_COLLEGE_COLUMNS)
      .eq("id", collegeId)
      .maybeSingle();

    if (error || !data) {
      return null;
    }
    return mapCollegeRow(data as Record<string, unknown>);
  }

  async findMatchingCollege(
    normalizedName: string,
    state: string,
    district: string
  ): Promise<CollegeDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("colleges")
      .select(INTERNAL_COLLEGE_COLUMNS)
      .eq("normalized_name", normalizedName)
      .ilike("state", state)
      .ilike("district", district)
      .maybeSingle();

    return data ? mapCollegeRow(data as Record<string, unknown>) : null;
  }

  async findPendingRequestDuplicate(
    proposedName: string,
    state: string,
    district: string
  ): Promise<CollegeAdditionRequestDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("college_addition_requests")
      .select("*")
      .eq("status", "pending")
      .ilike("proposed_name", proposedName)
      .ilike("state", state)
      .ilike("district", district)
      .maybeSingle();

    return data ? mapRequestRow(data as Record<string, unknown>) : null;
  }

  async createAdditionRequest(input: {
    requestedBy: string;
    proposedName: string;
    universityName: string;
    state: string;
    district: string;
    websiteUrl: string | null;
    aisheCode: string | null;
  }): Promise<CollegeAdditionRequestDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("college_addition_requests")
      .insert({
        requested_by: input.requestedBy,
        proposed_name: input.proposedName,
        university_name: input.universityName,
        state: input.state,
        district: input.district,
        website_url: input.websiteUrl,
        aishe_code: input.aisheCode,
        status: "pending",
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create college request: ${error?.message ?? "unknown"}`);
    }

    return mapRequestRow(data as Record<string, unknown>);
  }

  async listAdditionRequests(
    status?: CollegeRequestStatus,
    page = 1,
    limit = 20
  ): Promise<{ items: CollegeAdditionRequestDTO[]; total: number }> {
    const admin = getSupabaseAdminClient();
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    let query = admin
      .from("college_addition_requests")
      .select("*", { count: "exact" });

    if (status) {
      query = query.eq("status", status);
    }

    const { data, count, error } = await query
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) {
      throw new Error(`Failed to list college requests: ${error.message}`);
    }

    return {
      items: (data ?? []).map((r) => mapRequestRow(r as Record<string, unknown>)),
      total: count ?? 0,
    };
  }

  async getAdditionRequestById(
    requestId: string
  ): Promise<CollegeAdditionRequestDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("college_addition_requests")
      .select("*")
      .eq("id", requestId)
      .maybeSingle();

    if (error || !data) {
      return null;
    }
    return mapRequestRow(data as Record<string, unknown>);
  }

  async createCollege(input: {
    name: string;
    universityName: string;
    state: string;
    district: string;
    aisheCode: string | null;
    isPartner: boolean;
    allowedEmailDomains: string[];
  }): Promise<CollegeDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("colleges")
      .insert({
        name: input.name,
        normalized_name: normalizeCollegeName(input.name),
        university_name: input.universityName,
        state: input.state,
        district: input.district,
        aishe_code: input.aisheCode,
        is_partner: input.isPartner,
        allowed_email_domains: input.allowedEmailDomains,
        is_active: true,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create college: ${error?.message ?? "unknown"}`);
    }

    return mapCollegeRow(data as Record<string, unknown>);
  }

  async updateAdditionRequestStatus(
    requestId: string,
    fields: {
      status: CollegeRequestStatus;
      resolvedCollegeId?: string | null;
      reviewedBy: string;
      reviewerNotes?: string | null;
      rejectionReason?: string | null;
    }
  ): Promise<CollegeAdditionRequestDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("college_addition_requests")
      .update({
        status: fields.status,
        resolved_college_id: fields.resolvedCollegeId ?? null,
        reviewed_by: fields.reviewedBy,
        reviewer_notes: fields.reviewerNotes ?? null,
        rejection_reason: fields.rejectionReason ?? null,
      })
      .eq("id", requestId)
      .eq("status", "pending")
      .select("*")
      .maybeSingle();

    if (error) {
      throw new Error(`Failed to update college request: ${error.message}`);
    }
    if (!data) {
      throw new ApiError(
        422,
        "UNPROCESSABLE_ENTITY",
        "Request has already been processed."
      );
    }

    return mapRequestRow(data as Record<string, unknown>);
  }

  async approveAdditionRequestAtomic(params: {
    requestId: string;
    reviewedBy: string;
    isPartner: boolean;
    emailDomain?: string | null;
    reviewerNotes?: string | null;
  }) {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.rpc("approve_college_addition_request", {
      p_request_id: params.requestId,
      p_reviewed_by: params.reviewedBy,
      p_is_partner: params.isPartner,
      p_email_domain: params.emailDomain ?? null,
      p_reviewer_notes: params.reviewerNotes ?? null,
    });
    if (error) {
      throw new Error(`Atomic college approval failed: ${error.message}`);
    }
    const payload = data as Record<string, unknown> | null;
    const outcome = payload?.outcome;
    if (outcome === "not_found") {
      return { outcome: "not_found" as const };
    }
    if (outcome === "already_processed") {
      return {
        outcome: "already_processed" as const,
        currentStatus: String(payload?.currentStatus ?? "processed"),
      };
    }
    if (outcome !== "approved" || !payload?.request) {
      throw new Error("Unexpected response from atomic college approval RPC.");
    }
    return {
      outcome: "approved" as const,
      collegeId: String(payload.collegeId),
      reusedExisting: Boolean(payload.reusedExisting),
      request: mapRequestRow(payload.request as Record<string, unknown>),
    };
  }

  async upsertApprovedStudents(
    collegeId: string,
    entries: ApprovedStudentRosterEntry[]
  ): Promise<number> {
    const admin = getSupabaseAdminClient();
    const rows = entries.map((e) => ({
      college_id: collegeId,
      roll_number: e.rollNumber.trim(),
      institutional_email: e.studentEmail ?? null,
      academic_year: e.academicYear ?? null,
    }));

    const { data, error } = await admin
      .from("college_approved_students")
      .upsert(rows, { onConflict: "college_id,roll_number" })
      .select("id");

    if (error) {
      throw new Error(`Failed to upsert approved students: ${error.message}`);
    }

    return data?.length ?? rows.length;
  }
}

export const defaultCollegesRepository = new SupabaseCollegesRepository();
