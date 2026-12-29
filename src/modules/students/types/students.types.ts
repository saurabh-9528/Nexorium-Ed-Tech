export type RegistrationCategory =
  | "partner_college"
  | "non_partner_college"
  | "unlisted_college";

export type VerificationStatus =
  | "unverified"
  | "pending_review"
  | "verified"
  | "rejected";

export type VerificationMethod =
  | "domain_email"
  | "approved_list"
  | "whitelist_match"
  | "document_review";

export interface StudentProfileDTO {
  id: string;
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
  idProofStoragePath: string | null;
  verificationStatus: VerificationStatus;
  verificationMethod: VerificationMethod | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  resubmissionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovedStudentMatch {
  id: string;
  collegeId: string;
  rollNumber: string;
  institutionalEmail: string | null;
  isClaimed: boolean;
}
