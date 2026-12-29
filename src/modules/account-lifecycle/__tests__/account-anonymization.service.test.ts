import { describe, expect, it, vi } from "vitest";
import {
  approveAndAnonymizeDeletionRequest,
  buildAnonymizedEmail,
  rejectDeletionRequest,
} from "@/modules/account-lifecycle/services/account-anonymization.service";
import type {
  AccountAnonymizationRepository,
  TargetUserSummary,
} from "@/modules/account-lifecycle/repositories/account-anonymization.repository";
import type { AccountDeletionRequestDTO } from "@/modules/account-lifecycle/types/account-lifecycle.types";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";

const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

function makeAdmin(
  role: "platform_admin" | "super_admin" | "student" = "platform_admin",
  userId = "admin-1"
): AuthenticatedContext {
  return {
    userId,
    email: "admin@example.test",
    profile: {
      id: userId,
      email: "admin@example.test",
      fullName: "Admin",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "ra", userId, role, collegeId: null }],
    activeRoles: [role],
    partnerCollegeId: null,
  };
}

function makeHarness(
  reqOverrides: Partial<AccountDeletionRequestDTO> = {},
  targetOverrides: Partial<TargetUserSummary> = {},
  nowIso = "2027-01-05T00:00:00.000Z"
) {
  let req: AccountDeletionRequestDTO = {
    id: "req-1",
    userId: "user-1",
    status: "awaiting_admin_review",
    requestedAt: "2026-12-01T00:00:00.000Z",
    recoveryDeadline: "2026-12-31T00:00:00.000Z",
    cancelledAt: null,
    recoveredAt: null,
    requestReason: "Done studying",
    lifecycleVersion: 1,
    processingStatus: "none",
    processingAttempts: 0,
    storageCleanedAt: null,
    authAnonymizedAt: null,
    emailReleasedAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...reqOverrides,
  };

  const target: TargetUserSummary = {
    id: "user-1",
    email: "student@example.test",
    accountStatus: "active",
    isActive: true,
    anonymizedAt: null,
    roles: ["student"],
    idProofStoragePath: "user-1/id.pdf",
    resumeStoragePaths: ["user-1/resume.pdf"],
    ...targetOverrides,
  };

  const events: string[] = [];
  const audit = vi.fn();

  const repo: AccountAnonymizationRepository = {
    listEligibleRequests: async () => ({ items: [req], total: 1 }),
    getRequestById: async () => ({ ...req }),
    getTargetUserSummary: async () => ({ ...target }),
    countActiveSuperAdmins: async () => 1,
    acquireProcessingLock: async (_id, adminId, iso) => {
      if (req.processingStatus === "processing") return null;
      req = {
        ...req,
        adminDecisionBy: adminId,
        adminDecisionAt: iso,
        processingStatus: "processing",
        processingAttempts: (req.processingAttempts ?? 0) + 1,
      };
      events.push("lock");
      return { ...req };
    },
    markStorageCleaned: async (_id, iso) => {
      req = { ...req, storageCleanedAt: iso };
      events.push("markStorageCleaned");
    },
    markAuthAnonymized: async (_id, iso) => {
      req = { ...req, authAnonymizedAt: iso };
      events.push("markAuthAnonymized");
    },
    markEmailReleased: async (_id, iso) => {
      req = { ...req, emailReleasedAt: iso, processingError: null };
      events.push("markEmailReleased");
      return { ...req };
    },
    deleteVerificationDocument: async () => {
      events.push("deleteStorage");
    },
    deleteResumeDocuments: async () => {
      events.push("deleteResumes");
    },
    anonymizeDatabaseRecords: async (_uid, email, iso) => {
      target.email = email;
      target.anonymizedAt = iso;
      events.push("anonymizeDb");
    },
    lockAuthUser: async () => {
      events.push("lockAuth");
    },
    releaseAuthEmail: async () => {
      events.push("releaseAuthEmail");
    },
    markProcessingCompleted: async (_id, iso) => {
      req = {
        ...req,
        status: "approved_deleted",
        processingStatus: "completed",
        processingCompletedAt: iso,
      };
      events.push("complete");
      return { ...req };
    },
    markProcessingFailed: async (_id, error) => {
      req = { ...req, processingStatus: "failed", processingError: error };
      events.push("failed");
    },
    markRequestRejected: async (_id, adminId, reason, iso) => {
      req = {
        ...req,
        status: "rejected",
        adminDecisionBy: adminId,
        adminDecisionAt: iso,
        rejectionReason: reason,
      };
      return { ...req };
    },
  };

  return {
    getReq: () => req,
    getTarget: () => target,
    events,
    audit,
    repo,
    deps: { repo, audit, now: () => new Date(nowIso) },
  };
}

describe("P05C-04E account anonymization service", () => {
  it("completes storage cleanup, DB anonymization, Auth release, and audit in safe order", async () => {
    const h = makeHarness();
    const res = await approveAndAnonymizeDeletionRequest(makeAdmin(), "req-1", meta, h.deps);

    expect(res.status).toBe("approved_deleted");
    expect(res.processingStatus).toBe("completed");
    expect(res.emailReleasedAt).toBeTruthy();
    expect(h.getTarget().email).toBe(buildAnonymizedEmail("user-1"));
    expect(h.events).toEqual([
      "lock",
      "deleteStorage",
      "deleteResumes",
      "markStorageCleaned",
      "anonymizeDb",
      "lockAuth",
      "markAuthAnonymized",
      "complete",
      "releaseAuthEmail",
      "markEmailReleased",
    ]);
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "account.deletion.anonymized" })
    );
  });

  it("blocks approval before the 30-day recovery deadline expires", async () => {
    const h = makeHarness({}, {}, "2026-12-30T23:59:59.000Z");
    await expect(
      approveAndAnonymizeDeletionRequest(makeAdmin(), "req-1", meta, h.deps)
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(h.events).toEqual([]);
  });

  it("blocks self-approval and non-admin callers", async () => {
    const h = makeHarness();
    await expect(
      approveAndAnonymizeDeletionRequest(makeAdmin("student"), "req-1", meta, h.deps)
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      approveAndAnonymizeDeletionRequest(makeAdmin("platform_admin", "user-1"), "req-1", meta, h.deps)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("protects the last active super_admin and requires super_admin to delete super_admin", async () => {
    const h = makeHarness({}, { roles: ["super_admin"] });
    await expect(
      approveAndAnonymizeDeletionRequest(makeAdmin("platform_admin"), "req-1", meta, h.deps)
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      approveAndAnonymizeDeletionRequest(makeAdmin("super_admin"), "req-1", meta, h.deps)
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it("handles idempotent replay and concurrent lock conflicts cleanly", async () => {
    const hDone = makeHarness({
      status: "approved_deleted",
      processingStatus: "completed",
      emailReleasedAt: "2027-01-05T00:00:00.000Z",
    });
    const replay = await approveAndAnonymizeDeletionRequest(makeAdmin(), "req-1", meta, hDone.deps);
    expect(replay.status).toBe("approved_deleted");
    expect(hDone.events).toEqual([]);

    const hLocked = makeHarness({ processingStatus: "processing" });
    await expect(
      approveAndAnonymizeDeletionRequest(makeAdmin(), "req-1", meta, hLocked.deps)
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("does not release email on Auth lock failure and supports safe resumable retry", async () => {
    const h = makeHarness();
    const authSpy = vi.spyOn(h.repo, "lockAuthUser").mockRejectedValueOnce(new Error("GoTrue timeout"));

    await expect(
      approveAndAnonymizeDeletionRequest(makeAdmin(), "req-1", meta, h.deps)
    ).rejects.toMatchObject({ statusCode: 502 });
    expect(h.getReq().processingStatus).toBe("failed");
    expect(h.getReq().emailReleasedAt).toBeNull();
    expect(h.getReq().storageCleanedAt).toBeTruthy();

    // Retry skips already-cleaned Storage and succeeds!
    authSpy.mockResolvedValueOnce(undefined);
    h.events.length = 0;
    const retried = await approveAndAnonymizeDeletionRequest(makeAdmin(), "req-1", meta, h.deps);
    expect(retried.status).toBe("approved_deleted");
    expect(retried.processingStatus).toBe("completed");
    expect(h.events).not.toContain("deleteStorage");
    expect(h.events.indexOf("complete")).toBeLessThan(h.events.indexOf("releaseAuthEmail"));
  });

  it("rejects deletion request with reason and writes audit without reactivating", async () => {
    const h = makeHarness();
    const rejected = await rejectDeletionRequest(
      makeAdmin(),
      "req-1",
      { reason: "Pending legal investigation" },
      meta,
      h.deps
    );
    expect(rejected.status).toBe("rejected");
    expect(rejected.rejectionReason).toBe("Pending legal investigation");
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "account.deletion.rejected" })
    );
  });

  it("still audits and returns 502 when recording processing failure also fails", async () => {
    const h = makeHarness();
    vi.spyOn(h.repo, "lockAuthUser").mockRejectedValueOnce(new Error("GoTrue timeout"));
    vi.spyOn(h.repo, "markProcessingFailed").mockRejectedValueOnce(
      new Error("audit DB timeout")
    );

    await expect(
      approveAndAnonymizeDeletionRequest(makeAdmin(), "req-1", meta, h.deps)
    ).rejects.toMatchObject({ statusCode: 502 });
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "account.deletion.anonymization_failed" })
    );
    expect(h.getReq().emailReleasedAt).toBeNull();
  });

  it("resumes cleanly after finalization failure without re-running Storage or Auth anonymization", async () => {
    const h = makeHarness();
    const origComplete = h.repo.markProcessingCompleted.bind(h.repo);
    vi.spyOn(h.repo, "markProcessingCompleted").mockRejectedValueOnce(
      new Error("DB timeout during finalization")
    );

    await expect(
      approveAndAnonymizeDeletionRequest(makeAdmin(), "req-1", meta, h.deps)
    ).rejects.toMatchObject({ statusCode: 502 });

    expect(h.getReq().processingStatus).toBe("failed");
    expect(h.getReq().storageCleanedAt).toBeTruthy();
    expect(h.getReq().authAnonymizedAt).toBeTruthy();
    expect(h.getReq().emailReleasedAt).toBeNull();

    // Retry skips BOTH storage cleanup and Auth lock, completes durably, then releases email!
    vi.spyOn(h.repo, "markProcessingCompleted").mockImplementationOnce(origComplete);
    h.events.length = 0;
    const retried = await approveAndAnonymizeDeletionRequest(makeAdmin(), "req-1", meta, h.deps);
    expect(retried.status).toBe("approved_deleted");
    expect(retried.processingStatus).toBe("completed");
    expect(h.events).not.toContain("deleteStorage");
    expect(h.events).not.toContain("deleteResumes");
    expect(h.events).not.toContain("lockAuth");
    expect(h.events).toContain("complete");
    expect(h.events).toContain("releaseAuthEmail");
    expect(h.events.indexOf("complete")).toBeLessThan(h.events.indexOf("releaseAuthEmail"));
  });

  it("resumes ONLY email release if Step 5 failed after durable completion", async () => {
    const h = makeHarness({
      status: "approved_deleted",
      processingStatus: "completed",
      storageCleanedAt: "2027-01-05T00:00:00.000Z",
      authAnonymizedAt: "2027-01-05T00:00:00.000Z",
      emailReleasedAt: null,
    });
    const res = await approveAndAnonymizeDeletionRequest(makeAdmin(), "req-1", meta, h.deps);
    expect(res.emailReleasedAt).toBeTruthy();
    expect(h.events).toEqual(["releaseAuthEmail", "markEmailReleased"]);
  });
});
