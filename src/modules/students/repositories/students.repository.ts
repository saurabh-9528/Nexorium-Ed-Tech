import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  ApprovedStudentMatch,
  RegistrationCategory,
  StudentProfileDTO,
  VerificationMethod,
  VerificationStatus,
} from "@/modules/students/types/students.types";

export const VERIFICATION_BUCKET = "student-verification-docs";

function mapStudentProfileRow(row: Record<string, unknown>): StudentProfileDTO {
  return {
    id: row.id as string,
    userId: row.user_id as string,
    collegeId: (row.college_id as string | null) ?? null,
    collegeAdditionRequestId:
      (row.college_addition_request_id as string | null) ?? null,
    registrationCategory: row.registration_category as RegistrationCategory,
    state: row.state as string,
    district: row.district as string,
    universityName: (row.university_name as string | null) ?? null,
    collegeNameSnapshot: row.college_name_snapshot as string,
    degree: row.degree as string,
    course: row.course as string,
    department: row.department as string,
    academicYear: Number(row.academic_year),
    semester: Number(row.semester),
    rollNumber: row.roll_number as string,
    institutionalEmail: (row.institutional_email as string | null) ?? null,
    idProofStoragePath: (row.id_proof_storage_path as string | null) ?? null,
    verificationStatus: row.verification_status as VerificationStatus,
    verificationMethod: (row.verification_method as VerificationMethod | null) ?? null,
    verifiedBy: (row.verified_by as string | null) ?? null,
    verifiedAt: (row.verified_at as string | null) ?? null,
    rejectionReason: (row.rejection_reason as string | null) ?? null,
    resubmissionCount: Number(row.resubmission_count ?? 0),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export interface UpsertStudentProfileParams {
  userId: string;
  collegeId: string | null;
  collegeAdditionRequestId: string | null;
  registrationCategory: RegistrationCategory;
  state: string;
  district: string;
  universityName: string | null;
  collegeNameSnapshot: string;
  degree: string;
  course: string;
  department: string;
  academicYear: number;
  semester: number;
  rollNumber: string;
  institutionalEmail: string | null;
  verificationStatus: VerificationStatus;
  verificationMethod: VerificationMethod | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  resubmissionCount?: number;
}

export interface StudentsRepository {
  getByUserId(userId: string): Promise<StudentProfileDTO | null>;
  upsertProfile(params: UpsertStudentProfileParams): Promise<StudentProfileDTO>;
  findApprovedStudentMatch(
    collegeId: string,
    rollNumber: string,
    email: string
  ): Promise<ApprovedStudentMatch | null>;
  claimApprovedStudent(approvedId: string, userId: string): Promise<void>;
  updateVerificationDocPath(
    userId: string,
    storagePath: string,
    newStatus: VerificationStatus
  ): Promise<StudentProfileDTO>;
  listVerifications(options: {
    collegeId?: string;
    status?: VerificationStatus;
    page: number;
    limit: number;
  }): Promise<{ items: StudentProfileDTO[]; total: number }>;
  updateVerificationDecision(
    userId: string,
    params: {
      verificationStatus: VerificationStatus;
      verificationMethod: VerificationMethod | null;
      verifiedBy: string | null;
      verifiedAt: string | null;
      rejectionReason: string | null;
    }
  ): Promise<StudentProfileDTO>;
  uploadVerificationDocToStorage(
    storagePath: string,
    buffer: Buffer,
    contentType: string
  ): Promise<void>;
  createSignedDocUrl(storagePath: string, expiresInSeconds: number): Promise<string>;
}

export class SupabaseStudentsRepository implements StudentsRepository {
  async getByUserId(userId: string): Promise<StudentProfileDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("student_profiles")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    if (error || !data) {
      return null;
    }
    return mapStudentProfileRow(data as Record<string, unknown>);
  }

  async upsertProfile(params: UpsertStudentProfileParams): Promise<StudentProfileDTO> {
    const admin = getSupabaseAdminClient();
    const payload: Record<string, unknown> = {
      user_id: params.userId,
      college_id: params.collegeId,
      college_addition_request_id: params.collegeAdditionRequestId,
      registration_category: params.registrationCategory,
      state: params.state,
      district: params.district,
      university_name: params.universityName,
      college_name_snapshot: params.collegeNameSnapshot,
      degree: params.degree,
      course: params.course,
      department: params.department,
      academic_year: params.academicYear,
      semester: params.semester,
      roll_number: params.rollNumber,
      institutional_email: params.institutionalEmail,
      verification_status: params.verificationStatus,
      verification_method: params.verificationMethod,
      verified_by: params.verifiedBy,
      verified_at: params.verifiedAt,
      rejection_reason: params.rejectionReason,
    };

    if (params.resubmissionCount !== undefined) {
      payload.resubmission_count = params.resubmissionCount;
    }

    const { data, error } = await admin
      .from("student_profiles")
      .upsert(payload, { onConflict: "user_id" })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to save student profile: ${error?.message ?? "unknown"}`);
    }
    return mapStudentProfileRow(data as Record<string, unknown>);
  }

  async findApprovedStudentMatch(
    collegeId: string,
    rollNumber: string,
    email: string
  ): Promise<ApprovedStudentMatch | null> {
    const admin = getSupabaseAdminClient();
    const { data: byRoll } = await admin
      .from("college_approved_students")
      .select("id, college_id, roll_number, institutional_email, is_claimed")
      .eq("college_id", collegeId)
      .eq("is_claimed", false)
      .eq("roll_number", rollNumber)
      .limit(1)
      .maybeSingle();

    const data =
      byRoll ??
      (
        await admin
          .from("college_approved_students")
          .select("id, college_id, roll_number, institutional_email, is_claimed")
          .eq("college_id", collegeId)
          .eq("is_claimed", false)
          .eq("institutional_email", email)
          .limit(1)
          .maybeSingle()
      ).data;

    if (!data) {
      return null;
    }

    return {
      id: data.id as string,
      collegeId: data.college_id as string,
      rollNumber: data.roll_number as string,
      institutionalEmail: (data.institutional_email as string | null) ?? null,
      isClaimed: Boolean(data.is_claimed),
    };
  }

  async claimApprovedStudent(approvedId: string, userId: string): Promise<void> {
    const admin = getSupabaseAdminClient();
    const { error } = await admin
      .from("college_approved_students")
      .update({
        is_claimed: true,
        claimed_by_user_id: userId,
      })
      .eq("id", approvedId)
      .eq("is_claimed", false);

    if (error) {
      throw new Error(`Failed to claim approved student record: ${error.message}`);
    }
  }

  async updateVerificationDocPath(
    userId: string,
    storagePath: string,
    newStatus: VerificationStatus
  ): Promise<StudentProfileDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("student_profiles")
      .update({
        id_proof_storage_path: storagePath,
        verification_status: newStatus,
      })
      .eq("user_id", userId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to update verification doc: ${error?.message ?? "unknown"}`);
    }

    return mapStudentProfileRow(data as Record<string, unknown>);
  }

  async listVerifications(options: {
    collegeId?: string;
    status?: VerificationStatus;
    page: number;
    limit: number;
  }): Promise<{ items: StudentProfileDTO[]; total: number }> {
    const admin = getSupabaseAdminClient();
    const from = (options.page - 1) * options.limit;
    const to = from + options.limit - 1;

    let query = admin
      .from("student_profiles")
      .select("*", { count: "exact" });

    if (options.collegeId) {
      query = query.eq("college_id", options.collegeId);
    }
    if (options.status) {
      query = query.eq("verification_status", options.status);
    }

    const { data, count, error } = await query
      .order("updated_at", { ascending: false })
      .range(from, to);

    if (error) {
      throw new Error(`Failed to list verifications: ${error.message}`);
    }

    return {
      items: (data ?? []).map((r) => mapStudentProfileRow(r as Record<string, unknown>)),
      total: count ?? 0,
    };
  }

  async updateVerificationDecision(
    userId: string,
    params: {
      verificationStatus: VerificationStatus;
      verificationMethod: VerificationMethod | null;
      verifiedBy: string | null;
      verifiedAt: string | null;
      rejectionReason: string | null;
    }
  ): Promise<StudentProfileDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("student_profiles")
      .update({
        verification_status: params.verificationStatus,
        verification_method: params.verificationMethod,
        verified_by: params.verifiedBy,
        verified_at: params.verifiedAt,
        rejection_reason: params.rejectionReason,
      })
      .eq("user_id", userId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to update verification decision: ${error?.message ?? "unknown"}`);
    }

    return mapStudentProfileRow(data as Record<string, unknown>);
  }

  async uploadVerificationDocToStorage(
    storagePath: string,
    buffer: Buffer,
    contentType: string
  ): Promise<void> {
    const admin = getSupabaseAdminClient();
    const { error } = await admin.storage
      .from(VERIFICATION_BUCKET)
      .upload(storagePath, buffer, {
        contentType,
        upsert: false,
      });

    if (error) {
      throw new Error(`Storage upload failed: ${error.message}`);
    }
  }

  async createSignedDocUrl(
    storagePath: string,
    expiresInSeconds: number
  ): Promise<string> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.storage
      .from(VERIFICATION_BUCKET)
      .createSignedUrl(storagePath, expiresInSeconds);

    if (error || !data?.signedUrl) {
      throw new Error(`Failed to generate signed URL: ${error?.message ?? "unknown"}`);
    }

    return data.signedUrl;
  }
}

export const defaultStudentsRepository = new SupabaseStudentsRepository();
