import { describe, expect, it, vi } from "vitest";
import { InMemoryRateLimiter } from "@/shared/lib/rate-limit";
import {
  getVerificationDocSignedUrl,
  resubmitStudentVerification,
  reviewStudentVerification,
  saveStudentAcademics,
  uploadStudentVerificationDoc,
} from "@/modules/students/services/students.service";
import type { CollegesRepository } from "@/modules/colleges/repositories/colleges.repository";
import type { CollegeDTO } from "@/modules/colleges/types/colleges.types";
import type { StudentsRepository } from "@/modules/students/repositories/students.repository";
import type { StudentProfileDTO } from "@/modules/students/types/students.types";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

const partnerCollege: CollegeDTO = {
  id: "col-a",
  name: "Partner Institute A",
  normalizedName: "partner institute a",
  aisheCode: null,
  universityName: "Univ A",
  state: "Karnataka",
  district: "Bengaluru",
  city: "Bengaluru",
  isPartner: true,
  allowedEmailDomains: ["inst-a.ac.in"],
  isActive: true,
};

const nonPartnerCollege: CollegeDTO = {
  ...partnerCollege,
  id: "col-b",
  name: "Non-Partner College B",
  normalizedName: "non-partner college b",
  isPartner: false,
  allowedEmailDomains: [],
};

function makeStudentProfile(overrides: Partial<StudentProfileDTO> = {}): StudentProfileDTO {
  return {
    id: "sp-1",
    userId: "student-1",
    collegeId: "col-a",
    collegeAdditionRequestId: null,
    registrationCategory: "partner_college",
    state: "Karnataka",
    district: "Bengaluru",
    universityName: "Univ A",
    collegeNameSnapshot: "Partner Institute A",
    degree: "B.Tech",
    course: "CSE",
    department: "CSE",
    academicYear: 2,
    semester: 4,
    rollNumber: "21CSE001",
    institutionalEmail: "student@gmail.com",
    idProofStoragePath: "student-1/doc.pdf",
    verificationStatus: "pending_review",
    verificationMethod: null,
    verifiedBy: null,
    verifiedAt: null,
    rejectionReason: null,
    resubmissionCount: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeCollegesRepo(college: CollegeDTO): CollegesRepository {
  return {
    searchColleges: async () => ({ items: [], total: 0 }),
    getCollegeById: async () => college,
    findMatchingCollege: async () => null,
    findPendingRequestDuplicate: async () => null,
    createAdditionRequest: async () => {
      throw new Error("unused");
    },
    listAdditionRequests: async () => ({ items: [], total: 0 }),
    getAdditionRequestById: async () => null,
    createCollege: async () => college,
    updateAdditionRequestStatus: async () => {
      throw new Error("unused");
    },
    upsertApprovedStudents: async () => 0,
  };
}

function makeStudentsRepo(initial: StudentProfileDTO | null): StudentsRepository {
  return {
    getByUserId: async () => initial,
    upsertProfile: async (params) =>
      makeStudentProfile({
        ...params,
        resubmissionCount: params.resubmissionCount ?? initial?.resubmissionCount ?? 0,
      }),
    findApprovedStudentMatch: async () => null,
    claimApprovedStudent: async () => {},
    updateVerificationDocPath: async () => makeStudentProfile(),
    listVerifications: async () => ({ items: [], total: 0 }),
    updateVerificationDecision: async (_uid, p) => makeStudentProfile({ ...p }),
    uploadVerificationDocToStorage: async () => {},
    createSignedDocUrl: async () => "https://signed.example.com/doc",
  };
}

function makeCollegeAdmin(collegeId: string): AuthenticatedContext {
  return {
    userId: "cadmin-1",
    email: "cadmin@college.ac.in",
    profile: {
      id: "cadmin-1",
      email: "cadmin@college.ac.in",
      fullName: "Admin",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: "cadmin-1", role: "college_admin", collegeId }],
    activeRoles: ["college_admin"],
    partnerCollegeId: collegeId,
  };
}

describe("students.service", () => {
  const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

  it("auto-verifies Partner College student via domain_email match", async () => {
    const saved = await saveStudentAcademics(
      "student-1",
      "aarav@inst-a.ac.in",
      {
        registrationCategory: "partner_college",
        collegeId: "col-a",
        state: "Karnataka",
        district: "Bengaluru",
        universityName: "Univ A",
        degree: "B.Tech",
        courseName: "CSE",
        department: "CSE",
        academicYear: 2,
        semester: 4,
        rollNumber: "21CSE001",
      },
      meta,
      {
        studentsRepo: makeStudentsRepo(null),
        collegesRepo: makeCollegesRepo(partnerCollege),
        rateLimiter: new InMemoryRateLimiter(),
        audit: vi.fn(),
      }
    );

    expect(saved.verificationStatus).toBe("verified");
    expect(saved.verificationMethod).toBe("domain_email");
  });

  it("auto-verifies Partner College student via approved_list match", async () => {
    const repo = makeStudentsRepo(null);
    const claimSpy = vi.fn().mockResolvedValue(undefined);
    repo.findApprovedStudentMatch = async () => ({
      id: "wl-1",
      collegeId: "col-a",
      rollNumber: "21CSE001",
      institutionalEmail: null,
      isClaimed: false,
    });
    repo.claimApprovedStudent = claimSpy;

    const saved = await saveStudentAcademics(
      "student-1",
      "aarav@gmail.com",
      {
        registrationCategory: "partner_college",
        collegeId: "col-a",
        state: "Karnataka",
        district: "Bengaluru",
        universityName: "Univ A",
        degree: "B.Tech",
        courseName: "CSE",
        department: "CSE",
        academicYear: 2,
        semester: 4,
        rollNumber: "21CSE001",
      },
      meta,
      {
        studentsRepo: repo,
        collegesRepo: makeCollegesRepo(partnerCollege),
        rateLimiter: new InMemoryRateLimiter(),
        audit: vi.fn(),
      }
    );

    expect(claimSpy).toHaveBeenCalledWith("wl-1", "student-1");
    expect(saved.verificationStatus).toBe("verified");
    expect(saved.verificationMethod).toBe("approved_list");
  });

  it("never auto-verifies non-partner college students (anti-spoofing)", async () => {
    const saved = await saveStudentAcademics(
      "student-1",
      "aarav@gmail.com",
      {
        registrationCategory: "non_partner_college",
        collegeId: "col-b",
        state: "Karnataka",
        district: "Bengaluru",
        universityName: "Univ A",
        degree: "B.Tech",
        courseName: "CSE",
        department: "CSE",
        academicYear: 2,
        semester: 4,
        rollNumber: "21CSE001",
      },
      meta,
      {
        studentsRepo: makeStudentsRepo(null),
        collegesRepo: makeCollegesRepo(nonPartnerCollege),
        rateLimiter: new InMemoryRateLimiter(),
        audit: vi.fn(),
        notificationDeps: createNotificationTestDeps().deps,
      }
    );

    expect(saved.verificationStatus).toBe("pending_review");
    expect(saved.verificationMethod).toBeNull();
  });

  it("enforces max 3 resubmissions after rejection", async () => {
    const maxedOut = makeStudentProfile({
      verificationStatus: "rejected",
      rejectionReason: "Blurry ID",
      resubmissionCount: 3,
    });

    await expect(
      resubmitStudentVerification(
        "student-1",
        "aarav@gmail.com",
        {
          registrationCategory: "partner_college",
          collegeId: "col-a",
          state: "Karnataka",
          district: "Bengaluru",
          universityName: "Univ A",
          degree: "B.Tech",
          courseName: "CSE",
          department: "CSE",
          academicYear: 2,
          semester: 4,
          rollNumber: "21CSE001",
        },
        meta,
        {
          studentsRepo: makeStudentsRepo(maxedOut),
          collegesRepo: makeCollegesRepo(partnerCollege),
          rateLimiter: new InMemoryRateLimiter(),
          audit: vi.fn(),
        }
      )
    ).rejects.toMatchObject({ statusCode: 422, code: "UNPROCESSABLE_ENTITY" });
  });

  it("enforces strict cross-college isolation for college_admin review and doc access", async () => {
    const studentInCollegeA = makeStudentProfile({ collegeId: "col-a" });
    const adminOfCollegeB = makeCollegeAdmin("col-b");
    const deps = {
      studentsRepo: makeStudentsRepo(studentInCollegeA),
      collegesRepo: makeCollegesRepo(partnerCollege),
      rateLimiter: new InMemoryRateLimiter(),
      audit: vi.fn(),
    };

    await expect(
      reviewStudentVerification(
        adminOfCollegeB,
        "student-1",
        { decision: "verified" },
        meta,
        deps
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      getVerificationDocSignedUrl(adminOfCollegeB, "student-1", deps)
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("rejects zero-byte document uploads without touching storage, DB, or audit logs (DEFECT-P05C-02)", async () => {
    const existingProfile = makeStudentProfile({
      idProofStoragePath: "student-1/existing-valid.pdf",
      verificationStatus: "rejected",
    });
    const repo = makeStudentsRepo(existingProfile);
    const uploadSpy = vi.spyOn(repo, "uploadVerificationDocToStorage");
    const updatePathSpy = vi.spyOn(repo, "updateVerificationDocPath");
    const auditSpy = vi.fn();

    await expect(
      uploadStudentVerificationDoc(
        "student-1",
        Buffer.alloc(0),
        "application/pdf",
        meta,
        {
          studentsRepo: repo,
          collegesRepo: makeCollegesRepo(partnerCollege),
          rateLimiter: new InMemoryRateLimiter(),
          audit: auditSpy,
          notificationDeps: createNotificationTestDeps().deps,
        }
      )
    ).rejects.toMatchObject({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Empty files are not allowed. Please upload a valid document.",
    });

    expect(uploadSpy).not.toHaveBeenCalled();
    expect(updatePathSpy).not.toHaveBeenCalled();
    expect(auditSpy).not.toHaveBeenCalled();
  });

  it("replaces a document safely without modifying storage when replacement fails validation (DEFECT-P05C-02)", async () => {
    const existingProfile = makeStudentProfile({
      idProofStoragePath: "student-1/existing-valid.pdf",
      verificationStatus: "rejected",
    });
    const repo = makeStudentsRepo(existingProfile);
    const uploadSpy = vi.spyOn(repo, "uploadVerificationDocToStorage");
    const updatePathSpy = vi.spyOn(repo, "updateVerificationDocPath");
    const auditSpy = vi.fn();

    await expect(
      uploadStudentVerificationDoc(
        "student-1",
        Buffer.from("not a valid pdf"),
        "application/pdf",
        meta,
        {
          studentsRepo: repo,
          collegesRepo: makeCollegesRepo(partnerCollege),
          rateLimiter: new InMemoryRateLimiter(),
          audit: auditSpy,
          notificationDeps: createNotificationTestDeps().deps,
        }
      )
    ).rejects.toMatchObject({ statusCode: 400, code: "VALIDATION_ERROR" });

    expect(uploadSpy).not.toHaveBeenCalled();
    expect(updatePathSpy).not.toHaveBeenCalled();
    expect(auditSpy).not.toHaveBeenCalled();
  });
});
