export type OpportunityType = "internship" | "placement";
export type LocationMode = "remote" | "onsite" | "hybrid";
export type OpportunityStatus = "draft" | "open" | "closed" | "filled";
export type ApplicationStatus =
  | "applied"
  | "shortlisted"
  | "interviewing"
  | "offered"
  | "rejected"
  | "withdrawn";

export interface OpportunityDTO {
  id: string;
  opportunityType: OpportunityType;
  partnerId: string;
  organizationName: string;
  title: string;
  description: string;
  locationMode: LocationMode;
  location: string | null;
  stipendOrCtcText: string;
  targetCollegeId: string | null;
  allowedDegrees: string[];
  minAcademicYear: number;
  applicationDeadline: string;
  status: OpportunityStatus;
  createdAt: string;
  updatedAt: string;
}

export interface OpportunityWithEligibilityDTO extends OpportunityDTO {
  isEligible: boolean;
  ineligibilityReasons: string[];
}

export interface OpportunityApplicationDTO {
  id: string;
  opportunityId: string;
  studentId: string;
  resumeStoragePath: string;
  coverNote: string | null;
  status: ApplicationStatus;
  partnerNotes: string | null;
  appliedAt: string;
  updatedAt: string;
}
