import { describe, expect, it, vi } from "vitest";
import {
  listPartnerOpportunityApplications,
  updateApplicationStatus,
} from "@/modules/internships/services/internships.service";
import {
  getCollegePlacementSummary,
  getPartnerApplicationResumeUrl,
} from "@/modules/placements/services/placements.service";
import type { OpportunitiesRepository } from "@/modules/internships/repositories/opportunities.repository";
import type { PlacementsRepository } from "@/modules/placements/repositories/placements.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type {
  OpportunityApplicationDTO,
  OpportunityDTO,
} from "@/modules/internships/types/internships.types";

function makePartner(id: string): AuthenticatedContext {
  return {
    userId: id,
    email: `${id}@partner.com`,
    profile: {
      id,
      email: `${id}@partner.com`,
      fullName: id,
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: id, role: "partner", collegeId: null }],
    activeRoles: ["partner"],
    partnerCollegeId: null,
  };
}

function makeCollegeAdmin(collegeId: string): AuthenticatedContext {
  return {
    userId: "cadmin-1",
    email: "cadmin@college.ac.in",
    profile: {
      id: "cadmin-1",
      email: "cadmin@college.ac.in",
      fullName: "College Admin",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: "cadmin-1", role: "college_admin", collegeId }],
    activeRoles: ["college_admin"],
    partnerCollegeId: collegeId,
  };
}

const sampleOpp: OpportunityDTO = {
  id: "opp-a",
  opportunityType: "placement",
  partnerId: "partner-a",
  organizationName: "Org A",
  title: "SDE",
  description: "Role",
  locationMode: "remote",
  location: null,
  stipendOrCtcText: "10 LPA",
  targetCollegeId: null,
  allowedDegrees: [],
  minAcademicYear: 1,
  applicationDeadline: new Date(Date.now() + 86400_000).toISOString(),
  status: "open",
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const sampleApp: OpportunityApplicationDTO = {
  id: "app-1",
  opportunityId: "opp-a",
  studentId: "stu-1",
  resumeStoragePath: "stu-1/resume.pdf",
  coverNote: null,
  status: "applied",
  partnerNotes: null,
  appliedAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function makeOppRepo(): OpportunitiesRepository {
  return {
    listOpenOpportunities: async () => [sampleOpp],
    listPartnerOpportunities: async () => [sampleOpp],
    getOpportunityById: async () => sampleOpp,
    collegeExistsAndActive: async () => true,
    getStudentEligibilityProfile: async () => null,
    createOpportunity: async () => sampleOpp,
    getExistingApplication: async () => null,
    createApplication: async () => sampleApp,
    listStudentApplications: async () => [sampleApp],
    listApplicationsForOpportunity: async () => [sampleApp],
    getApplicationById: async () => sampleApp,
    updateApplicationStatus: async (_id, status, partnerNotes) => ({
      ...sampleApp,
      status,
      partnerNotes,
    }),
    uploadResumeToStorage: async () => {},
  };
}

describe("placements & partner isolation", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

  it("blocks Partner B from viewing or updating applications to Partner A's posting", async () => {
    const partnerB = makePartner("partner-b");
    const deps = { repo: makeOppRepo(), audit: vi.fn() };

    await expect(
      listPartnerOpportunityApplications(partnerB, "opp-a", deps)
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      updateApplicationStatus(partnerB, "app-1", "shortlisted", null, meta, deps)
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("blocks college_admin from querying another college's placement summary", async () => {
    const placementsRepo: PlacementsRepository = {
      getCollegePlacementSummary: async (collegeId) => ({
        collegeId,
        totalApplications: 10,
        shortlistedCount: 4,
        interviewingCount: 2,
        offeredCount: 1,
      }),
    };

    await expect(
      getCollegePlacementSummary(makeCollegeAdmin("col-a"), "col-b", {
        repo: placementsRepo,
      })
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    const own = await getCollegePlacementSummary(
      makeCollegeAdmin("col-a"),
      "col-a",
      { repo: placementsRepo }
    );
    expect(own.offeredCount).toBe(1);
  });

  it("blocks Partner B from generating signed resume URL for Partner A's applicant, allows Partner A", async () => {
    const placementsRepo: PlacementsRepository = {
      getCollegePlacementSummary: async (collegeId) => ({
        collegeId,
        totalApplications: 0,
        shortlistedCount: 0,
        interviewingCount: 0,
        offeredCount: 0,
      }),
    };
    const signSpy = vi.fn().mockResolvedValue("https://signed.example.com/resume.pdf");
    const auditSpy = vi.fn();
    const deps = {
      repo: placementsRepo,
      oppRepo: makeOppRepo(),
      createResumeSignedUrl: signSpy,
      audit: auditSpy,
    };

    await expect(
      getPartnerApplicationResumeUrl(makePartner("partner-b"), "app-1", meta, deps)
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    const res = await getPartnerApplicationResumeUrl(
      makePartner("partner-a"),
      "app-1",
      meta,
      deps
    );
    expect(res.signedUrl).toBe("https://signed.example.com/resume.pdf");
    expect(auditSpy).toHaveBeenCalledOnce();
  });
});
