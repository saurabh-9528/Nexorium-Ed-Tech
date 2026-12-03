import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  ApplicationStatus,
  LocationMode,
  OpportunityApplicationDTO,
  OpportunityDTO,
  OpportunityStatus,
  OpportunityType,
} from "@/modules/internships/types/internships.types";
import type { CreateOpportunityInput } from "@/modules/internships/schemas/internships.schema";
import type { StudentEligibilityProfile } from "@/modules/internships/services/eligibility.service";

export const RESUMES_BUCKET = "student-resumes";

function mapOpportunityRow(row: Record<string, unknown>): OpportunityDTO {
  return {
    id: row.id as string,
    opportunityType: row.opportunity_type as OpportunityType,
    partnerId: row.partner_id as string,
    organizationName: row.organization_name as string,
    title: row.title as string,
    description: row.description as string,
    locationMode: row.location_mode as LocationMode,
    location: (row.location as string | null) ?? null,
    stipendOrCtcText: row.stipend_or_ctc_text as string,
    targetCollegeId: (row.target_college_id as string | null) ?? null,
    allowedDegrees: (row.allowed_degrees as string[]) ?? [],
    minAcademicYear: Number(row.min_academic_year ?? 1),
    applicationDeadline: row.application_deadline as string,
    status: row.status as OpportunityStatus,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function mapApplicationRow(row: Record<string, unknown>): OpportunityApplicationDTO {
  return {
    id: row.id as string,
    opportunityId: row.opportunity_id as string,
    studentId: row.student_id as string,
    resumeStoragePath: row.resume_storage_path as string,
    coverNote: (row.cover_note as string | null) ?? null,
    status: row.status as ApplicationStatus,
    partnerNotes: (row.partner_notes as string | null) ?? null,
    appliedAt: row.applied_at as string,
    updatedAt: row.updated_at as string,
  };
}

export interface OpportunitiesRepository {
  listOpenOpportunities(type: OpportunityType): Promise<OpportunityDTO[]>;
  listPartnerOpportunities(partnerId: string): Promise<OpportunityDTO[]>;
  getOpportunityById(opportunityId: string): Promise<OpportunityDTO | null>;
  collegeExistsAndActive(collegeId: string): Promise<boolean>;
  getStudentEligibilityProfile(
    studentId: string
  ): Promise<StudentEligibilityProfile | null>;
  createOpportunity(
    partnerId: string,
    type: OpportunityType,
    input: CreateOpportunityInput
  ): Promise<OpportunityDTO>;
  getExistingApplication(
    opportunityId: string,
    studentId: string
  ): Promise<OpportunityApplicationDTO | null>;
  createApplication(params: {
    opportunityId: string;
    studentId: string;
    resumeStoragePath: string;
    coverNote: string | null;
  }): Promise<OpportunityApplicationDTO>;
  listStudentApplications(studentId: string): Promise<OpportunityApplicationDTO[]>;
  listApplicationsForOpportunity(
    opportunityId: string
  ): Promise<OpportunityApplicationDTO[]>;
  getApplicationById(
    applicationId: string
  ): Promise<OpportunityApplicationDTO | null>;
  updateApplicationStatus(
    applicationId: string,
    status: ApplicationStatus,
    partnerNotes: string | null
  ): Promise<OpportunityApplicationDTO>;
  uploadResumeToStorage(storagePath: string, buffer: Buffer): Promise<void>;
}

export class SupabaseOpportunitiesRepository implements OpportunitiesRepository {
  async listOpenOpportunities(type: OpportunityType): Promise<OpportunityDTO[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("opportunities")
      .select("*")
      .eq("opportunity_type", type)
      .eq("status", "open")
      .order("application_deadline", { ascending: true });

    if (error) {
      throw new Error(`Failed to list opportunities: ${error.message}`);
    }
    return (data ?? []).map((r) => mapOpportunityRow(r as Record<string, unknown>));
  }

  async listPartnerOpportunities(partnerId: string): Promise<OpportunityDTO[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("opportunities")
      .select("*")
      .eq("partner_id", partnerId)
      .order("created_at", { ascending: false });

    if (error) {
      throw new Error(`Failed to list partner opportunities: ${error.message}`);
    }
    return (data ?? []).map((r) => mapOpportunityRow(r as Record<string, unknown>));
  }

  async getOpportunityById(opportunityId: string): Promise<OpportunityDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("opportunities")
      .select("*")
      .eq("id", opportunityId)
      .maybeSingle();

    return data ? mapOpportunityRow(data as Record<string, unknown>) : null;
  }

  async collegeExistsAndActive(collegeId: string): Promise<boolean> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("colleges")
      .select("id")
      .eq("id", collegeId)
      .eq("is_active", true)
      .maybeSingle();

    return Boolean(data);
  }

  async getStudentEligibilityProfile(
    studentId: string
  ): Promise<StudentEligibilityProfile | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("student_profiles")
      .select("verification_status, college_id, academic_year, degree")
      .eq("user_id", studentId)
      .maybeSingle();

    if (!data) return null;
    return {
      verificationStatus: (data.verification_status as string | null) ?? null,
      collegeId: (data.college_id as string | null) ?? null,
      academicYear:
        data.academic_year !== null && data.academic_year !== undefined
          ? Number(data.academic_year)
          : null,
      degree: (data.degree as string | null) ?? null,
    };
  }

  async createOpportunity(
    partnerId: string,
    type: OpportunityType,
    input: CreateOpportunityInput
  ): Promise<OpportunityDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("opportunities")
      .insert({
        opportunity_type: type,
        partner_id: partnerId,
        organization_name: input.organizationName,
        title: input.title,
        description: input.description,
        location_mode: input.locationMode,
        location: input.location ?? null,
        stipend_or_ctc_text: input.stipendOrCtcText,
        target_college_id: input.targetCollegeId ?? null,
        allowed_degrees: input.allowedDegrees,
        min_academic_year: input.minAcademicYear,
        application_deadline: input.applicationDeadline,
        status: input.status,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to create opportunity: ${error?.message ?? "unknown"}`);
    }
    return mapOpportunityRow(data as Record<string, unknown>);
  }

  async getExistingApplication(
    opportunityId: string,
    studentId: string
  ): Promise<OpportunityApplicationDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("opportunity_applications")
      .select("*")
      .eq("opportunity_id", opportunityId)
      .eq("student_id", studentId)
      .maybeSingle();

    return data ? mapApplicationRow(data as Record<string, unknown>) : null;
  }

  async createApplication(params: {
    opportunityId: string;
    studentId: string;
    resumeStoragePath: string;
    coverNote: string | null;
  }): Promise<OpportunityApplicationDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("opportunity_applications")
      .insert({
        opportunity_id: params.opportunityId,
        student_id: params.studentId,
        resume_storage_path: params.resumeStoragePath,
        cover_note: params.coverNote,
        status: "applied",
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to submit application: ${error?.message ?? "unknown"}`);
    }
    return mapApplicationRow(data as Record<string, unknown>);
  }

  async listStudentApplications(
    studentId: string
  ): Promise<OpportunityApplicationDTO[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("opportunity_applications")
      .select("*")
      .eq("student_id", studentId)
      .order("applied_at", { ascending: false });

    if (error) {
      throw new Error(`Failed to list applications: ${error.message}`);
    }
    return (data ?? []).map((r) => mapApplicationRow(r as Record<string, unknown>));
  }

  async listApplicationsForOpportunity(
    opportunityId: string
  ): Promise<OpportunityApplicationDTO[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("opportunity_applications")
      .select("*")
      .eq("opportunity_id", opportunityId)
      .order("applied_at", { ascending: false });

    if (error) {
      throw new Error(`Failed to list opportunity applications: ${error.message}`);
    }
    return (data ?? []).map((r) => mapApplicationRow(r as Record<string, unknown>));
  }

  async getApplicationById(
    applicationId: string
  ): Promise<OpportunityApplicationDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("opportunity_applications")
      .select("*")
      .eq("id", applicationId)
      .maybeSingle();

    return data ? mapApplicationRow(data as Record<string, unknown>) : null;
  }

  async updateApplicationStatus(
    applicationId: string,
    status: ApplicationStatus,
    partnerNotes: string | null
  ): Promise<OpportunityApplicationDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("opportunity_applications")
      .update({
        status,
        partner_notes: partnerNotes,
      })
      .eq("id", applicationId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to update application: ${error?.message ?? "unknown"}`);
    }
    return mapApplicationRow(data as Record<string, unknown>);
  }

  async uploadResumeToStorage(storagePath: string, buffer: Buffer): Promise<void> {
    const admin = getSupabaseAdminClient();
    const { error } = await admin.storage
      .from(RESUMES_BUCKET)
      .upload(storagePath, buffer, {
        contentType: "application/pdf",
        upsert: false,
      });

    if (error) {
      throw new Error(`Resume upload failed: ${error.message}`);
    }
  }
}

export const defaultOpportunitiesRepository = new SupabaseOpportunitiesRepository();
