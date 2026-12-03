import { describe, expect, it } from "vitest";
import { evaluateOpportunityEligibility } from "@/modules/internships/services/eligibility.service";
import type { OpportunityDTO } from "@/modules/internships/types/internships.types";

const futureDeadline = new Date(Date.now() + 7 * 86400 * 1000).toISOString();
const pastDeadline = new Date(Date.now() - 86400 * 1000).toISOString();

const baseOpp: OpportunityDTO = {
  id: "opp-1",
  opportunityType: "placement",
  partnerId: "partner-1",
  organizationName: "Acme Corp",
  title: "SDE-1",
  description: "Backend engineer",
  locationMode: "hybrid",
  location: "Bengaluru",
  stipendOrCtcText: "12 LPA",
  targetCollegeId: "col-a",
  allowedDegrees: ["B.Tech", "MCA"],
  minAcademicYear: 3,
  applicationDeadline: futureDeadline,
  status: "open",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe("eligibility.service", () => {
  it("blocks unverified students regardless of academic fields", () => {
    const res = evaluateOpportunityEligibility(baseOpp, {
      verificationStatus: "pending_review",
      collegeId: "col-a",
      academicYear: 4,
      degree: "B.Tech",
    });

    expect(res.isEligible).toBe(false);
    expect(res.reasons[0]).toContain("Verified student college status");
  });

  it("blocks wrong college on campus-specific drive", () => {
    const res = evaluateOpportunityEligibility(baseOpp, {
      verificationStatus: "verified",
      collegeId: "col-b",
      academicYear: 4,
      degree: "B.Tech",
    });

    expect(res.isEligible).toBe(false);
    expect(res.reasons[0]).toContain("target partner college");
  });

  it("blocks lower academic year and disallowed degree", () => {
    const res = evaluateOpportunityEligibility(baseOpp, {
      verificationStatus: "verified",
      collegeId: "col-a",
      academicYear: 2,
      degree: "B.Sc",
    });

    expect(res.isEligible).toBe(false);
    expect(res.reasons.length).toBe(2);
  });

  it("blocks expired deadline", () => {
    const res = evaluateOpportunityEligibility(
      { ...baseOpp, applicationDeadline: pastDeadline },
      {
        verificationStatus: "verified",
        collegeId: "col-a",
        academicYear: 4,
        degree: "B.Tech",
      }
    );

    expect(res.isEligible).toBe(false);
    expect(res.reasons[0]).toContain("deadline has passed");
  });

  it("allows eligible verified student (case-insensitive degree match)", () => {
    const res = evaluateOpportunityEligibility(baseOpp, {
      verificationStatus: "verified",
      collegeId: "col-a",
      academicYear: 4,
      degree: "b.tech",
    });

    expect(res.isEligible).toBe(true);
    expect(res.reasons).toEqual([]);
  });
});
