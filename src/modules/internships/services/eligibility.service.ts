import type { OpportunityDTO } from "@/modules/internships/types/internships.types";

export interface StudentEligibilityProfile {
  verificationStatus: string | null;
  collegeId: string | null;
  academicYear: number | null;
  degree: string | null;
}

export interface EligibilityResult {
  isEligible: boolean;
  reasons: string[];
}

export function evaluateOpportunityEligibility(
  opportunity: OpportunityDTO,
  student: StudentEligibilityProfile | null,
  now = new Date()
): EligibilityResult {
  const reasons: string[] = [];

  if (opportunity.status !== "open") {
    reasons.push("This opportunity is not currently open.");
  }

  if (new Date(opportunity.applicationDeadline).getTime() <= now.getTime()) {
    reasons.push("The application deadline has passed.");
  }

  if (!student || student.verificationStatus !== "verified") {
    reasons.push("Verified student college status is required to apply.");
  } else {
    if (
      opportunity.targetCollegeId &&
      student.collegeId !== opportunity.targetCollegeId
    ) {
      reasons.push("This opportunity is restricted to students of the target partner college.");
    }

    if (
      student.academicYear === null ||
      student.academicYear < opportunity.minAcademicYear
    ) {
      reasons.push(
        `Minimum academic year ${opportunity.minAcademicYear} is required.`
      );
    }

    if (opportunity.allowedDegrees.length > 0) {
      const normalizedStudentDegree = (student.degree ?? "").trim().toLowerCase();
      const allowed = opportunity.allowedDegrees.some(
        (d) => d.trim().toLowerCase() === normalizedStudentDegree
      );
      if (!allowed) {
        reasons.push(
          `Eligible degrees: ${opportunity.allowedDegrees.join(", ")}.`
        );
      }
    }
  }

  return {
    isEligible: reasons.length === 0,
    reasons,
  };
}
