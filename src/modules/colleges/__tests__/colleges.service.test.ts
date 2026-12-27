import { describe, expect, it, vi } from "vitest";
import {
  reviewCollegeAdditionRequest,
  submitCollegeAdditionRequest,
  uploadApprovedStudentRoster,
} from "@/modules/colleges/services/colleges.service";
import type { CollegesRepository } from "@/modules/colleges/repositories/colleges.repository";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import type {
  CollegeAdditionRequestDTO,
  CollegeDTO,
} from "@/modules/colleges/types/colleges.types";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

const partnerCollege: CollegeDTO = {
  id: "col-partner-1",
  name: "IIT Bombay",
  normalizedName: "iit bombay",
  aisheCode: "U-0306",
  universityName: "IIT Bombay",
  state: "Maharashtra",
  district: "Mumbai",
  city: "Mumbai",
  isPartner: true,
  allowedEmailDomains: ["iitb.ac.in"],
  isActive: true,
};

function makeCollegeAdmin(collegeId: string): AuthenticatedContext {
  return {
    userId: "admin-1",
    email: "cadmin@iitb.ac.in",
    profile: {
      id: "admin-1",
      email: "cadmin@iitb.ac.in",
      fullName: "College Admin",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: "admin-1", role: "college_admin", collegeId }],
    activeRoles: ["college_admin"],
    partnerCollegeId: collegeId,
  };
}

function makePlatformAdmin(): AuthenticatedContext {
  return {
    ...makeCollegeAdmin("col-partner-1"),
    roles: [{ id: "r2", userId: "admin-1", role: "platform_admin", collegeId: null }],
    activeRoles: ["platform_admin"],
    partnerCollegeId: null,
  };
}

const pendingRequest: CollegeAdditionRequestDTO = {
  id: "req-1",
  requestedBy: "student-1",
  proposedName: "New Engineering College",
  universityName: "Anna University",
  state: "Tamil Nadu",
  district: "Chennai",
  websiteUrl: "https://nec.edu.in",
  aisheCode: null,
  status: "pending",
  resolvedCollegeId: null,
  reviewedBy: null,
  reviewerNotes: null,
  rejectionReason: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe("colleges.service", () => {
  it("blocks duplicate college addition request when college already exists", async () => {
    const repo: CollegesRepository = {
      searchColleges: async () => ({ items: [], total: 0 }),
      getCollegeById: async () => partnerCollege,
      findMatchingCollege: async () => partnerCollege,
      findPendingRequestDuplicate: async () => null,
      createAdditionRequest: async () => pendingRequest,
      listAdditionRequests: async () => ({ items: [], total: 0 }),
      getAdditionRequestById: async () => pendingRequest,
      createCollege: async () => partnerCollege,
      updateAdditionRequestStatus: async () => pendingRequest,
      upsertApprovedStudents: async () => 1,
    };

    await expect(
      submitCollegeAdditionRequest(
        "student-1",
        {
          collegeName: "IIT Bombay",
          universityName: "IIT Bombay",
          state: "Maharashtra",
          district: "Mumbai",
        },
        { ipAddress: "127.0.0.1", userAgent: "vitest" },
        { repo, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 409, code: "CONFLICT" });
  });

  it("blocks college_admin of College A from uploading whitelist to College B", async () => {
    const repo: CollegesRepository = {
      searchColleges: async () => ({ items: [], total: 0 }),
      getCollegeById: async () => partnerCollege,
      findMatchingCollege: async () => null,
      findPendingRequestDuplicate: async () => null,
      createAdditionRequest: async () => pendingRequest,
      listAdditionRequests: async () => ({ items: [], total: 0 }),
      getAdditionRequestById: async () => pendingRequest,
      createCollege: async () => partnerCollege,
      updateAdditionRequestStatus: async () => pendingRequest,
      upsertApprovedStudents: async () => 1,
    };

    await expect(
      uploadApprovedStudentRoster(
        makeCollegeAdmin("col-other-999"),
        "col-partner-1",
        [{ rollNumber: "21B001" }],
        { ipAddress: "127.0.0.1", userAgent: "vitest" },
        { repo, audit: vi.fn() }
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("approves unlisted college request, creates college, and logs audit", async () => {
    const createCollege = vi.fn().mockResolvedValue(partnerCollege);
    const updateStatus = vi.fn().mockResolvedValue({
      ...pendingRequest,
      status: "approved",
      resolvedCollegeId: partnerCollege.id,
    });
    const audit = vi.fn();

    const repo: CollegesRepository = {
      searchColleges: async () => ({ items: [], total: 0 }),
      getCollegeById: async () => partnerCollege,
      findMatchingCollege: async () => null,
      findPendingRequestDuplicate: async () => null,
      createAdditionRequest: async () => pendingRequest,
      listAdditionRequests: async () => ({ items: [], total: 0 }),
      getAdditionRequestById: async () => pendingRequest,
      createCollege,
      updateAdditionRequestStatus: updateStatus,
      upsertApprovedStudents: async () => 1,
    };

    const res = await reviewCollegeAdditionRequest(
      makePlatformAdmin(),
      "req-1",
      { decision: "approved", isPartner: false, emailDomain: "nec.edu.in" },
      { ipAddress: "127.0.0.1", userAgent: "vitest" },
      {
        repo,
        audit,
        notificationDeps: createNotificationTestDeps().deps,
      }
    );

    expect(createCollege).toHaveBeenCalledOnce();
    expect(res.status).toBe("approved");
    expect(audit).toHaveBeenCalledOnce();
  });
});
