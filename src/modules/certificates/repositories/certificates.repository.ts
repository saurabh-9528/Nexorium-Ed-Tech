import "server-only";
import { getSupabaseAdminClient } from "@/shared/lib/supabase/admin";
import type {
  CertificateDTO,
  CertificateStatus,
  PublicCertificateVerificationDTO,
} from "@/modules/certificates/types/certificates.types";

function mapCertificateRow(row: Record<string, unknown>): CertificateDTO {
  return {
    id: row.id as string,
    studentId: row.student_id as string,
    courseId: row.course_id as string,
    enrollmentId: row.enrollment_id as string,
    certificateNumber: row.certificate_number as string,
    verificationCode: row.verification_code as string,
    status: row.status as CertificateStatus,
    revocationReason: (row.revocation_reason as string | null) ?? null,
    issuedAt: row.issued_at as string,
    revokedAt: (row.revoked_at as string | null) ?? null,
  };
}

export interface CertificatesRepository {
  getCourseInfo(courseId: string): Promise<{
    id: string;
    instructorId: string;
    requiresVerifiedStudent: boolean;
  } | null>;
  getEnrollment(
    studentId: string,
    courseId: string
  ): Promise<{ id: string; status: string; progressPercent: number } | null>;
  getStudentVerificationStatus(studentId: string): Promise<string | null>;
  getExistingCertificate(
    studentId: string,
    courseId: string
  ): Promise<CertificateDTO | null>;
  getCertificateById(certificateId: string): Promise<CertificateDTO | null>;
  createCertificate(params: {
    studentId: string;
    courseId: string;
    enrollmentId: string;
    certificateNumber: string;
    verificationCode: string;
  }): Promise<CertificateDTO>;
  revokeCertificate(
    certificateId: string,
    reason: string
  ): Promise<CertificateDTO>;
  listStudentCertificates(studentId: string): Promise<CertificateDTO[]>;
  verifyPublicByCode(
    verificationCode: string
  ): Promise<PublicCertificateVerificationDTO | null>;
}

export class SupabaseCertificatesRepository implements CertificatesRepository {
  async getCourseInfo(courseId: string) {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("courses")
      .select("id, instructor_id, requires_verified_student")
      .eq("id", courseId)
      .maybeSingle();

    if (!data) return null;
    return {
      id: data.id as string,
      instructorId: data.instructor_id as string,
      requiresVerifiedStudent: Boolean(data.requires_verified_student),
    };
  }

  async getEnrollment(studentId: string, courseId: string) {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("enrollments")
      .select("id, status, progress_percent")
      .eq("student_id", studentId)
      .eq("course_id", courseId)
      .maybeSingle();

    if (!data) return null;
    return {
      id: data.id as string,
      status: data.status as string,
      progressPercent: Number(data.progress_percent ?? 0),
    };
  }

  async getStudentVerificationStatus(studentId: string): Promise<string | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("student_profiles")
      .select("verification_status")
      .eq("user_id", studentId)
      .maybeSingle();

    return (data?.verification_status as string | undefined) ?? null;
  }

  async getExistingCertificate(
    studentId: string,
    courseId: string
  ): Promise<CertificateDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("certificates")
      .select("*")
      .eq("student_id", studentId)
      .eq("course_id", courseId)
      .maybeSingle();

    return data ? mapCertificateRow(data as Record<string, unknown>) : null;
  }

  async getCertificateById(certificateId: string): Promise<CertificateDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("certificates")
      .select("*")
      .eq("id", certificateId)
      .maybeSingle();

    return data ? mapCertificateRow(data as Record<string, unknown>) : null;
  }

  async createCertificate(params: {
    studentId: string;
    courseId: string;
    enrollmentId: string;
    certificateNumber: string;
    verificationCode: string;
  }): Promise<CertificateDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("certificates")
      .insert({
        student_id: params.studentId,
        course_id: params.courseId,
        enrollment_id: params.enrollmentId,
        certificate_number: params.certificateNumber,
        verification_code: params.verificationCode,
        status: "issued",
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to issue certificate: ${error?.message ?? "unknown"}`);
    }
    return mapCertificateRow(data as Record<string, unknown>);
  }

  async revokeCertificate(
    certificateId: string,
    reason: string
  ): Promise<CertificateDTO> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("certificates")
      .update({
        status: "revoked",
        revocation_reason: reason,
        revoked_at: new Date().toISOString(),
      })
      .eq("id", certificateId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(`Failed to revoke certificate: ${error?.message ?? "unknown"}`);
    }
    return mapCertificateRow(data as Record<string, unknown>);
  }

  async listStudentCertificates(studentId: string): Promise<CertificateDTO[]> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin
      .from("certificates")
      .select("*")
      .eq("student_id", studentId)
      .order("issued_at", { ascending: false });

    if (error) {
      throw new Error(`Failed to list certificates: ${error.message}`);
    }
    return (data ?? []).map((r) => mapCertificateRow(r as Record<string, unknown>));
  }

  async verifyPublicByCode(
    verificationCode: string
  ): Promise<PublicCertificateVerificationDTO | null> {
    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.rpc("verify_certificate_public", {
      p_verification_code: verificationCode,
    });

    if (error) {
      throw new Error(`Certificate verification query failed: ${error.message}`);
    }
    if (!data || !Array.isArray(data) || data.length === 0) {
      return null;
    }

    const row = data[0] as Record<string, unknown>;
    return {
      certificateNumber: row.certificate_number as string,
      verificationCode: row.verification_code as string,
      status: row.status as CertificateStatus,
      revocationReason: (row.revocation_reason as string | null) ?? null,
      issuedAt: row.issued_at as string,
      revokedAt: (row.revoked_at as string | null) ?? null,
      courseTitle: row.course_title as string,
      studentName: row.student_name as string,
    };
  }
}

export const defaultCertificatesRepository = new SupabaseCertificatesRepository();
