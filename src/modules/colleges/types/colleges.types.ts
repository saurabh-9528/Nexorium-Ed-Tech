export type InstitutionCategory = "college" | "university" | "standalone";

export interface CollegeDTO {
  id: string;
  name: string;
  normalizedName: string;
  aisheCode: string | null;
  universityName: string | null;
  state: string;
  district: string;
  city: string | null;
  isPartner: boolean;
  allowedEmailDomains: string[];
  isActive: boolean;
  institutionCategory?: InstitutionCategory;
  institutionType?: string | null;
  managementType?: string | null;
  universityAisheCode?: string | null;
  websiteUrl?: string | null;
  establishmentYear?: number | null;
}

export type CollegeRequestStatus = "pending" | "approved" | "rejected" | "merged";

export interface CollegeAdditionRequestDTO {
  id: string;
  requestedBy: string;
  proposedName: string;
  universityName: string;
  state: string;
  district: string;
  websiteUrl: string | null;
  aisheCode: string | null;
  status: CollegeRequestStatus;
  resolvedCollegeId: string | null;
  reviewedBy: string | null;
  reviewerNotes: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApprovedStudentRosterEntry {
  rollNumber: string;
  studentEmail?: string | null;
  academicYear?: number | null;
}
