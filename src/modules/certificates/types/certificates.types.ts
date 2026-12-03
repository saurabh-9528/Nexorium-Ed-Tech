export type CertificateStatus = "issued" | "revoked";

export interface CertificateDTO {
  id: string;
  studentId: string;
  courseId: string;
  enrollmentId: string;
  certificateNumber: string;
  verificationCode: string;
  status: CertificateStatus;
  revocationReason: string | null;
  issuedAt: string;
  revokedAt: string | null;
}

export interface PublicCertificateVerificationDTO {
  certificateNumber: string;
  verificationCode: string;
  status: CertificateStatus;
  revocationReason: string | null;
  issuedAt: string;
  revokedAt: string | null;
  courseTitle: string;
  studentName: string;
}
