import { describe, expect, it, vi } from "vitest";
import { studentAcademicsSchema } from "@/modules/students/schemas/students.schema";
import { saveStudentAcademics } from "@/modules/students/services/students.service";
import type { CollegeDTO } from "@/modules/colleges/types/colleges.types";
import type { StudentProfileDTO } from "@/modules/students/types/students.types";
import { InMemoryRateLimiter } from "@/shared/lib/rate-limit";
import { createNotificationTestDeps } from "@/tests/helpers/notification-test-deps";

const META = { ipAddress: "127.0.0.1", userAgent: "vitest" };
const STUDENT_ID = "00000000-0000-4000-8000-000000000101";
const STANDALONE_ID = "00000000-0000-4000-8000-000000000201";
const COLLEGE_ID = "00000000-0000-4000-8000-000000000202";

const baseInput = {
  registrationCategory: "non_partner_college" as const,
  state: "Uttar Pradesh",
  district: "Moradabad",
  degree: "Diploma",
  courseName: "Computer Science",
  department: "CS",
  academicYear: 1,
  semester: 1,
  rollNumber: "POLY-001",
};

function makeDeps(college: CollegeDTO | null) {
  const savedProfiles: Record<string, unknown>[] = [];
  return {
    savedProfiles,
    deps: {
      studentsRepo: {
        getByUserId: vi.fn().mockResolvedValue(null),
        upsertProfile: vi.fn().mockImplementation(async (params) => {
          savedProfiles.push(params);
          return {
            id: "00000000-0000-4000-8000-000000000301",
            userId: params.userId,
            collegeId: params.collegeId,
            collegeAdditionRequestId: params.collegeAdditionRequestId,
            registrationCategory: params.registrationCategory,
            state: params.state,
            district: params.district,
            universityName: params.universityName,
            collegeNameSnapshot: params.collegeNameSnapshot,
            degree: params.degree,
            course: params.course,
            department: params.department,
            academicYear: params.academicYear,
            semester: params.semester,
            rollNumber: params.rollNumber,
            institutionalEmail: params.institutionalEmail,
            idProofStoragePath: null,
            verificationStatus: params.verificationStatus,
            verificationMethod: params.verificationMethod,
            verifiedBy: params.verifiedBy,
            verifiedAt: params.verifiedAt,
            rejectionReason: params.rejectionReason,
            resubmissionCount: 0,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          } satisfies StudentProfileDTO;
        }),
        findApprovedStudentMatch: vi.fn().mockResolvedValue(null),
        claimApprovedStudent: vi.fn().mockResolvedValue(undefined),
        updateVerificationDocPath: vi.fn(),
        listVerifications: vi.fn(),
        updateVerificationDecision: vi.fn(),
        uploadVerificationDocToStorage: vi.fn(),
        createSignedDocUrl: vi.fn(),
      },
      collegesRepo: {
        getCollegeById: vi.fn().mockResolvedValue(college),
        searchColleges: vi.fn(),
        findMatchingCollege: vi.fn(),
        findPendingRequestDuplicate: vi.fn(),
        createAdditionRequest: vi.fn(),
        listAdditionRequests: vi.fn(),
        getAdditionRequestById: vi.fn(),
        createCollege: vi.fn(),
        updateAdditionRequestStatus: vi.fn(),
        upsertApprovedStudents: vi.fn(),
      },
      rateLimiter: new InMemoryRateLimiter(),
      audit: vi.fn().mockResolvedValue(undefined),
      notificationDeps: createNotificationTestDeps().deps,
    },
  };
}

const standaloneCollege: CollegeDTO = {
  id: STANDALONE_ID,
  name: "Government Polytechnic Moradabad",
  normalizedName: "government polytechnic moradabad",
  aisheCode: "S-90001",
  universityName: null,
  state: "Uttar Pradesh",
  district: "Moradabad",
  city: null,
  isPartner: false,
  allowedEmailDomains: [],
  isActive: true,
  institutionCategory: "standalone",
};

const affiliatedCollege: CollegeDTO = {
  id: COLLEGE_ID,
  name: "Example Affiliated College",
  normalizedName: "example affiliated college",
  aisheCode: "C-90001",
  universityName: null,
  state: "Uttar Pradesh",
  district: "Moradabad",
  city: null,
  isPartner: false,
  allowedEmailDomains: [],
  isActive: true,
  institutionCategory: "college",
};

describe("Phase 03B standalone institution compatibility", () => {
  it("schema accepts null/empty universityName for DB-backed categories and rejects missing for unlisted_college", () => {
    const okStandalone = studentAcademicsSchema.safeParse({
      ...baseInput,
      collegeId: STANDALONE_ID,
      universityName: null,
    });
    expect(okStandalone.success).toBe(true);
    if (okStandalone.success) {
      expect(okStandalone.data.universityName).toBeNull();
    }

    const okEmpty = studentAcademicsSchema.safeParse({
      ...baseInput,
      collegeId: STANDALONE_ID,
      universityName: "   ",
    });
    expect(okEmpty.success).toBe(true);
    if (okEmpty.success) {
      expect(okEmpty.data.universityName).toBeNull();
    }

    const badUnlisted = studentAcademicsSchema.safeParse({
      ...baseInput,
      registrationCategory: "unlisted_college",
      collegeNameSnapshot: "New Unlisted College",
      universityName: null,
    });
    expect(badUnlisted.success).toBe(false);
  });

  it("saves standalone profile with null universityName and ignores stale client value", async () => {
    const { deps, savedProfiles } = makeDeps(standaloneCollege);
    const saved = await saveStudentAcademics(
      STUDENT_ID,
      "student@example.edu",
      {
        ...baseInput,
        collegeId: STANDALONE_ID,
        universityName: "Stale Previous University",
      },
      META,
      deps
    );
    expect(saved.universityName).toBeNull();
    expect(saved.verificationStatus).toBe("pending_review");
    expect(savedProfiles[0]?.universityName).toBeNull();
  });

  it("rejects ordinary affiliated college when universityName is missing in both request and DB", async () => {
    const { deps } = makeDeps(affiliatedCollege);
    await expect(
      saveStudentAcademics(
        STUDENT_ID,
        "student@example.edu",
        {
          ...baseInput,
          collegeId: COLLEGE_ID,
          universityName: null,
        },
        META,
        deps
      )
    ).rejects.toThrow("University name is required");
  });

  it("falls back to DB universityName for ordinary college when client omits it", async () => {
    const { deps, savedProfiles } = makeDeps({
      ...affiliatedCollege,
      universityName: "Dr. A.P.J. Abdul Kalam Technical University",
    });
    const saved = await saveStudentAcademics(
      STUDENT_ID,
      "student@example.edu",
      {
        ...baseInput,
        collegeId: COLLEGE_ID,
        universityName: null,
      },
      META,
      deps
    );
    expect(saved.universityName).toBe("Dr. A.P.J. Abdul Kalam Technical University");
    expect(savedProfiles[0]?.universityName).toBe("Dr. A.P.J. Abdul Kalam Technical University");
  });
});
