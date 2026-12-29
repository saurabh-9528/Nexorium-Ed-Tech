import { describe, expect, it, vi } from "vitest";
import { InMemoryRateLimiter } from "@/shared/lib/rate-limit";
import {
  RECOVERY_WINDOW_MS,
  calculateRecoveryDeadline,
  hashRecoveryToken,
  recoverAccount,
  requestAccountDeletion,
  requestAccountRecovery,
  resolveLocalMailpitHttpUrl,
} from "@/modules/account-lifecycle/services/account-lifecycle.service";
import type { AccountLifecycleRepository } from "@/modules/account-lifecycle/repositories/account-lifecycle.repository";
import type {
  AccountDeletionRequestDTO,
  LifecycleProfileState,
  RecoveryTokenRecord,
} from "@/modules/account-lifecycle/types/account-lifecycle.types";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";

const meta = { ipAddress: "127.0.0.1", userAgent: "vitest" };

function makeActor(overrides: Partial<AuthenticatedContext> = {}): AuthenticatedContext {
  return {
    userId: "user-1",
    email: "student@example.test",
    profile: {
      id: "user-1",
      email: "student@example.test",
      fullName: "Synthetic Student",
      mobile: "+919876543210",
      accountStatus: "active",
      isActive: true,
    },
    roles: [{ id: "r1", userId: "user-1", role: "student", collegeId: null }],
    activeRoles: ["student"],
    partnerCollegeId: null,
    ...overrides,
  };
}

function makeHarness(
  initialProfile: Partial<LifecycleProfileState> = {},
  initialTime = new Date("2026-12-01T00:00:00.000Z")
) {
  let clock = initialTime;
  const profile: LifecycleProfileState = {
    id: "user-1",
    email: "student@example.test",
    accountStatus: "active",
    isActive: true,
    deactivatedAt: null,
    sessionRevokedAt: null,
    roles: ["student"],
    ...initialProfile,
  };
  const requests = new Map<string, AccountDeletionRequestDTO>();
  const tokens = new Map<string, RecoveryTokenRecord>();
  let authBanned = false;
  let seq = 0;

  const repo: AccountLifecycleRepository = {
    getProfileStateById: async (id) => (id === profile.id ? { ...profile } : null),
    getProfileStateByEmail: async (email) =>
      email.toLowerCase() === profile.email.toLowerCase() ? { ...profile } : null,
    getActiveRequestByUserId: async (userId) =>
      Array.from(requests.values()).find(
        (r) =>
          r.userId === userId &&
          (r.status === "pending_recovery" || r.status === "awaiting_admin_review")
      ) ?? null,
    getRequestById: async (id) => requests.get(id) ?? null,
    createDeletionRequest: async (params) => {
      const hasActive = Array.from(requests.values()).some(
        (r) =>
          r.userId === params.userId &&
          (r.status === "pending_recovery" || r.status === "awaiting_admin_review")
      );
      if (hasActive) throw new Error("DUPLICATE_ACTIVE_REQUEST");
      const id = `req-${++seq}`;
      const dto: AccountDeletionRequestDTO = {
        id,
        userId: params.userId,
        status: "pending_recovery",
        requestedAt: params.requestedAt,
        recoveryDeadline: params.recoveryDeadline,
        cancelledAt: null,
        recoveredAt: null,
        requestReason: params.reason,
        lifecycleVersion: 1,
        createdAt: params.requestedAt,
        updatedAt: params.requestedAt,
      };
      requests.set(id, dto);
      return dto;
    },
    markRequestStatus: async (id, status, extra) => {
      const existing = requests.get(id);
      if (!existing) throw new Error("missing request");
      const updated: AccountDeletionRequestDTO = {
        ...existing,
        status,
        ...(extra?.recoveredAt !== undefined ? { recoveredAt: extra.recoveredAt } : {}),
        ...(extra?.cancelledAt !== undefined ? { cancelledAt: extra.cancelledAt } : {}),
        updatedAt: clock.toISOString(),
      };
      requests.set(id, updated);
      return updated;
    },
    markProfileDeactivated: async (_id, deactivatedAt, sessionRevokedAt) => {
      profile.deactivatedAt = deactivatedAt;
      profile.sessionRevokedAt = sessionRevokedAt;
    },
    clearProfileDeactivated: async () => {
      profile.deactivatedAt = null;
    },
    countActiveSuperAdmins: async () => 1,
    setAuthBan: async (_id, banned) => {
      authBanned = banned;
    },
    createRecoveryToken: async (params) => {
      const rec: RecoveryTokenRecord = {
        id: `tok-${++seq}`,
        requestId: params.requestId,
        userId: params.userId,
        tokenHash: params.tokenHash,
        expiresAt: params.expiresAt,
        consumedAt: null,
        createdAt: clock.toISOString(),
      };
      tokens.set(params.tokenHash, rec);
      return rec;
    },
    getRecoveryTokenByHash: async (hash) => tokens.get(hash) ?? null,
    consumeRecoveryToken: async (tokenId, consumedAt) => {
      for (const rec of tokens.values()) {
        if (rec.id === tokenId && !rec.consumedAt) {
          rec.consumedAt = consumedAt;
          return true;
        }
      }
      return false;
    },
    releaseRecoveryToken: async (tokenId, consumedAt) => {
      for (const rec of tokens.values()) {
        if (rec.id === tokenId && rec.consumedAt === consumedAt) {
          rec.consumedAt = null;
          return true;
        }
      }
      return false;
    },
  };

  const audit = vi.fn();
  let lastRawToken = "";
  const deps = {
    repo,
    rateLimiter: new InMemoryRateLimiter(),
    audit,
    now: () => clock,
    dispatchRecoveryToken: async ({ token }: { token: string }) => {
      lastRawToken = token;
    },
  };

  return {
    profile,
    requests,
    tokens,
    repo,
    audit,
    deps,
    getAuthBanned: () => authBanned,
    getLastRawToken: () => lastRawToken,
    setClock: (d: Date) => {
      clock = d;
    },
  };
}

describe("P05C-04D account-lifecycle service", () => {
  it("calculates exact 30 * 24h UTC recovery deadline", () => {
    const start = new Date("2026-12-01T00:00:00.000Z");
    const deadline = calculateRecoveryDeadline(start);
    expect(deadline.getTime() - start.getTime()).toBe(RECOVERY_WINDOW_MS);
    expect(deadline.toISOString()).toBe("2026-12-31T00:00:00.000Z");
  });

  it("creates deletion request, deactivates profile, revokes sessions, bans Auth, and audits", async () => {
    const h = makeHarness();
    const req = await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test", reason: "Taking a break" },
      meta,
      h.deps
    );

    expect(req.status).toBe("pending_recovery");
    expect(req.recoveryDeadline).toBe("2026-12-31T00:00:00.000Z");
    expect(h.profile.deactivatedAt).toBe("2026-12-01T00:00:00.000Z");
    expect(h.profile.sessionRevokedAt).toBe("2026-12-01T00:00:00.000Z");
    expect(h.getAuthBanned()).toBe(true);
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "account.deletion.requested",
        metadata: expect.objectContaining({ authBanApplied: true }),
      })
    );
  });

  it("rejects mismatched confirmation email and duplicate requests", async () => {
    const h = makeHarness();
    await expect(
      requestAccountDeletion(
        makeActor(),
        { confirm: true, confirmEmail: "other@example.test" },
        meta,
        h.deps
      )
    ).rejects.toMatchObject({ statusCode: 400 });

    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );

    await expect(
      requestAccountDeletion(
        makeActor(),
        { confirm: true, confirmEmail: "student@example.test" },
        meta,
        h.deps
      )
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("protects the last active super_admin and rejects suspended users", async () => {
    const hSuper = makeHarness({ roles: ["super_admin"] });
    await expect(
      requestAccountDeletion(
        makeActor({ activeRoles: ["super_admin"] }),
        { confirm: true, confirmEmail: "student@example.test" },
        meta,
        hSuper.deps
      )
    ).rejects.toMatchObject({ statusCode: 422 });

    const hSusp = makeHarness({ accountStatus: "suspended", isActive: false });
    await expect(
      requestAccountDeletion(
        makeActor(),
        { confirm: true, confirmEmail: "student@example.test" },
        meta,
        hSusp.deps
      )
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("cancels the deletion request if profile deactivation fails so no orphaned active request remains", async () => {
    const h = makeHarness();
    vi.spyOn(h.repo, "markProfileDeactivated").mockRejectedValueOnce(
      new Error("DB unavailable")
    );

    await expect(
      requestAccountDeletion(
        makeActor(),
        { confirm: true, confirmEmail: "student@example.test" },
        meta,
        h.deps
      )
    ).rejects.toThrow("DB unavailable");

    const requests = Array.from(h.requests.values());
    expect(requests).toHaveLength(1);
    expect(requests[0]?.status).toBe("cancelled");
    expect(requests[0]?.cancelledAt).toBeTruthy();
    expect(h.getAuthBanned()).toBe(false);
  });

  it("leaves the recovery token unconsumed when Auth unban fails so retry succeeds", async () => {
    const h = makeHarness();
    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );
    h.setClock(new Date("2026-12-16T00:00:00.000Z"));
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();

    const banSpy = vi.spyOn(h.repo, "setAuthBan").mockRejectedValueOnce(new Error("GoTrue down"));
    await expect(recoverAccount({ token: raw }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 502,
    });

    expect(Array.from(h.tokens.values())[0]?.consumedAt).toBeNull();
    expect(h.profile.deactivatedAt).toBeTruthy();
    // Auth ban stays in place because the unban call failed.
    expect(h.getAuthBanned()).toBe(true);

    // The one-shot rejection is consumed; the retry calls the real unban.
    const retried = await recoverAccount({ token: raw }, meta, h.deps);
    expect(retried.recovered).toBe(true);
    expect(h.profile.deactivatedAt).toBeNull();
    expect(h.getAuthBanned()).toBe(false);
    expect(banSpy).toHaveBeenCalledTimes(2);
    expect(Array.from(h.tokens.values())[0]?.consumedAt).toBeTruthy();
  });

  it("never uses local Mailpit delivery in production or for non-loopback URLs", () => {
    expect(
      resolveLocalMailpitHttpUrl({
        NODE_ENV: "production",
        LOCAL_MAILPIT_HTTP_URL: "http://127.0.0.1:8025",
      })
    ).toBeNull();
    expect(
      resolveLocalMailpitHttpUrl({
        NODE_ENV: "development",
        LOCAL_MAILPIT_HTTP_URL: "http://127.0.0.1:8025",
      })
    ).toBe("http://127.0.0.1:8025");
    expect(
      resolveLocalMailpitHttpUrl({
        NODE_ENV: "development",
        LOCAL_MAILPIT_HTTP_URL: "https://mail.example.com",
      })
    ).toBeNull();
    expect(resolveLocalMailpitHttpUrl({ NODE_ENV: "test" })).toBeNull();
  });

  it("keeps account deactivated and throws 502 if Auth ban fails", async () => {
    const h = makeHarness();
    vi.spyOn(h.repo, "setAuthBan").mockRejectedValue(new Error("GoTrue down"));

    await expect(
      requestAccountDeletion(
        makeActor(),
        { confirm: true, confirmEmail: "student@example.test" },
        meta,
        h.deps
      )
    ).rejects.toMatchObject({ statusCode: 502 });

    expect(h.profile.deactivatedAt).toBeTruthy();
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({ revocationStatus: "failed" }),
      })
    );
  });

  it("stores only SHA-256 token hash, allows recovery within 30 days, blocks replay, and preserves sessionRevokedAt", async () => {
    const h = makeHarness();
    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );
    const originalRevokedAt = h.profile.sessionRevokedAt;

    // Move clock to day 15
    h.setClock(new Date("2026-12-16T00:00:00.000Z"));
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();
    expect(raw.length).toBeGreaterThanOrEqual(32);
    expect(h.tokens.has(raw)).toBe(false);
    expect(h.tokens.has(hashRecoveryToken(raw))).toBe(true);

    const recovered = await recoverAccount({ token: raw }, meta, h.deps);
    expect(recovered).toMatchObject({ recovered: true, requiresFreshLogin: true });
    expect(h.profile.deactivatedAt).toBeNull();
    expect(h.profile.sessionRevokedAt).toBe(originalRevokedAt);
    expect(h.getAuthBanned()).toBe(false);

    // Replay rejected
    await expect(recoverAccount({ token: raw }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("rejects recovery at exact deadline and after deadline, transitioning to awaiting_admin_review", async () => {
    const h = makeHarness();
    const req = await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );

    // Issue token 10 minutes before deadline
    h.setClock(new Date("2026-12-30T23:50:00.000Z"));
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();

    // Advance to EXACT deadline
    h.setClock(new Date("2026-12-31T00:00:00.000Z"));
    await expect(recoverAccount({ token: raw }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 400,
    });

    // Request recovery after deadline transitions request to awaiting_admin_review
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    expect(h.requests.get(req.id)?.status).toBe("awaiting_admin_review");
  });

  it("blocks self-service recovery if account was administratively suspended during pending deletion", async () => {
    const h = makeHarness();
    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();

    // Admin suspends account during recovery window
    h.profile.accountStatus = "suspended";
    h.profile.isActive = false;

    await expect(recoverAccount({ token: raw }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(h.profile.deactivatedAt).toBeTruthy();
  });

  it("rejects unknown and expired tokens without unbanning Auth", async () => {
    const h = makeHarness();
    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );
    const banSpy = vi.spyOn(h.repo, "setAuthBan");

    await expect(
      recoverAccount({ token: "not-a-real-recovery-token" }, meta, h.deps)
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(banSpy).not.toHaveBeenCalled();
    expect(h.getAuthBanned()).toBe(true);
    expect(h.profile.deactivatedAt).toBeTruthy();

    h.setClock(new Date("2026-12-16T00:00:00.000Z"));
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();

    // Recovery tokens are valid for 30 minutes.
    h.setClock(new Date("2026-12-16T00:31:00.000Z"));
    await expect(recoverAccount({ token: raw }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(banSpy).not.toHaveBeenCalled();
    expect(h.getAuthBanned()).toBe(true);
    expect(Array.from(h.tokens.values())[0]?.consumedAt).toBeNull();
  });

  it("never unbans an administratively suspended account during self-service recovery", async () => {
    const h = makeHarness();
    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );
    h.setClock(new Date("2026-12-16T00:00:00.000Z"));
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();

    // Admin suspends the account after the recovery link was issued.
    h.profile.accountStatus = "suspended";
    h.profile.isActive = false;
    const banSpy = vi.spyOn(h.repo, "setAuthBan");

    await expect(recoverAccount({ token: raw }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(banSpy).not.toHaveBeenCalled();
    expect(h.getAuthBanned()).toBe(true);
    expect(h.profile.deactivatedAt).toBeTruthy();
    expect(Array.from(h.tokens.values())[0]?.consumedAt).toBeNull();
  });

  it("rate limits repeated recovery attempts before touching the token lookup", async () => {
    const h = makeHarness();
    for (let i = 0; i < 10; i += 1) {
      await expect(
        recoverAccount({ token: `invalid-token-${i}` }, meta, h.deps)
      ).rejects.toMatchObject({ statusCode: 400 });
    }
    await expect(recoverAccount({ token: "invalid-token-final" }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 429,
    });
  });

  it("allows only one of two concurrent recovery attempts to succeed", async () => {
    const h = makeHarness();
    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );
    const originalRevokedAt = h.profile.sessionRevokedAt;
    h.setClock(new Date("2026-12-16T00:00:00.000Z"));
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();

    const outcomes = await Promise.allSettled([
      recoverAccount({ token: raw }, meta, h.deps),
      recoverAccount({ token: raw }, meta, h.deps),
    ]);
    const fulfilled = outcomes.filter((outcome) => outcome.status === "fulfilled");
    const rejected = outcomes.filter((outcome) => outcome.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toMatchObject({
      reason: expect.objectContaining({ statusCode: 400 }),
    });
    expect(h.profile.deactivatedAt).toBeNull();
    expect(h.profile.sessionRevokedAt).toBe(originalRevokedAt);
    expect(h.getAuthBanned()).toBe(false);
    expect(Array.from(h.tokens.values())[0]?.consumedAt).toBeTruthy();
    expect(Array.from(h.requests.values())[0]?.status).toBe("recovered");
    expect(
      h.audit.mock.calls.filter(
        ([entry]) => (entry as { action?: string }).action === "account.deletion.recovered"
      )
    ).toHaveLength(1);
  });

  it("re-bans Auth and leaves the token retryable when token consumption fails", async () => {
    const h = makeHarness();
    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );
    h.setClock(new Date("2026-12-16T00:00:00.000Z"));
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();

    vi.spyOn(h.repo, "consumeRecoveryToken").mockRejectedValueOnce(
      new Error("DB unavailable")
    );
    await expect(recoverAccount({ token: raw }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 502,
    });
    expect(Array.from(h.tokens.values())[0]?.consumedAt).toBeNull();
    expect(Array.from(h.requests.values())[0]?.status).toBe("pending_recovery");
    expect(h.profile.deactivatedAt).toBeTruthy();
    expect(h.getAuthBanned()).toBe(true);

    const retried = await recoverAccount({ token: raw }, meta, h.deps);
    expect(retried.recovered).toBe(true);
    expect(h.profile.deactivatedAt).toBeNull();
    expect(h.getAuthBanned()).toBe(false);
  });

  it("compensates a request-status finalization failure and allows retry", async () => {
    const h = makeHarness();
    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );
    h.setClock(new Date("2026-12-16T00:00:00.000Z"));
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();

    const original = h.repo.markRequestStatus.bind(h.repo);
    let failedRecoveredOnce = false;
    const statusSpy = vi
      .spyOn(h.repo, "markRequestStatus")
      .mockImplementation(async (id, status, extra) => {
        if (status === "recovered" && !failedRecoveredOnce) {
          failedRecoveredOnce = true;
          throw new Error("DB unavailable");
        }
        return original(id, status, extra);
      });

    await expect(recoverAccount({ token: raw }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 502,
    });
    expect(Array.from(h.tokens.values())[0]?.consumedAt).toBeNull();
    expect(Array.from(h.requests.values())[0]?.status).toBe("pending_recovery");
    expect(Array.from(h.requests.values())[0]?.recoveredAt).toBeNull();
    expect(h.profile.deactivatedAt).toBeTruthy();
    expect(h.getAuthBanned()).toBe(true);
    expect(statusSpy).toHaveBeenCalledWith(expect.any(String), "pending_recovery", {
      recoveredAt: null,
    });

    const retried = await recoverAccount({ token: raw }, meta, h.deps);
    expect(retried.recovered).toBe(true);
    expect(Array.from(h.requests.values())[0]?.status).toBe("recovered");
    expect(Array.from(h.tokens.values())[0]?.consumedAt).toBeTruthy();
    expect(h.profile.deactivatedAt).toBeNull();
    expect(h.getAuthBanned()).toBe(false);
  });

  it("compensates a profile-restoration failure and allows retry", async () => {
    const h = makeHarness();
    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );
    h.setClock(new Date("2026-12-16T00:00:00.000Z"));
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();

    vi.spyOn(h.repo, "clearProfileDeactivated").mockRejectedValueOnce(
      new Error("DB unavailable")
    );
    await expect(recoverAccount({ token: raw }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 502,
    });
    expect(Array.from(h.tokens.values())[0]?.consumedAt).toBeNull();
    expect(Array.from(h.requests.values())[0]?.status).toBe("pending_recovery");
    expect(Array.from(h.requests.values())[0]?.recoveredAt).toBeNull();
    expect(h.profile.deactivatedAt).toBeTruthy();
    expect(h.getAuthBanned()).toBe(true);

    const retried = await recoverAccount({ token: raw }, meta, h.deps);
    expect(retried.recovered).toBe(true);
    expect(h.profile.deactivatedAt).toBeNull();
    expect(h.getAuthBanned()).toBe(false);
  });

  it("re-bans Auth if profile state cannot be re-read after unbanning", async () => {
    const h = makeHarness();
    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );
    h.setClock(new Date("2026-12-16T00:00:00.000Z"));
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();

    const original = h.repo.getProfileStateById.bind(h.repo);
    let reads = 0;
    vi.spyOn(h.repo, "getProfileStateById").mockImplementation(async (id) => {
      reads += 1;
      if (reads === 2) return null;
      return original(id);
    });

    await expect(recoverAccount({ token: raw }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 502,
    });
    expect(h.getAuthBanned()).toBe(true);
    expect(Array.from(h.tokens.values())[0]?.consumedAt).toBeNull();
    expect(h.profile.deactivatedAt).toBeTruthy();
  });

  it("re-bans Auth when an admin suspends the account during the unban window", async () => {
    const h = makeHarness();
    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );
    h.setClock(new Date("2026-12-16T00:00:00.000Z"));
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();

    const original = h.repo.getProfileStateById.bind(h.repo);
    let reads = 0;
    vi.spyOn(h.repo, "getProfileStateById").mockImplementation(async (id) => {
      reads += 1;
      if (reads === 2) {
        return { ...h.profile, accountStatus: "suspended", isActive: false };
      }
      return original(id);
    });

    await expect(recoverAccount({ token: raw }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(h.getAuthBanned()).toBe(true);
    expect(Array.from(h.tokens.values())[0]?.consumedAt).toBeNull();
    expect(Array.from(h.requests.values())[0]?.status).toBe("pending_recovery");
    expect(h.profile.deactivatedAt).toBeTruthy();
  });

  it("re-bans Auth when an admin suspends the account after finalization", async () => {
    const h = makeHarness();
    await requestAccountDeletion(
      makeActor(),
      { confirm: true, confirmEmail: "student@example.test" },
      meta,
      h.deps
    );
    h.setClock(new Date("2026-12-16T00:00:00.000Z"));
    await requestAccountRecovery({ email: "student@example.test" }, meta, h.deps);
    const raw = h.getLastRawToken();

    const original = h.repo.getProfileStateById.bind(h.repo);
    let reads = 0;
    vi.spyOn(h.repo, "getProfileStateById").mockImplementation(async (id) => {
      reads += 1;
      if (reads === 3) {
        return { ...h.profile, accountStatus: "suspended", isActive: false };
      }
      return original(id);
    });

    await expect(recoverAccount({ token: raw }, meta, h.deps)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(h.getAuthBanned()).toBe(true);
    expect(
      h.audit.mock.calls.some(
        ([entry]) => (entry as { action?: string }).action === "account.deletion.recovered"
      )
    ).toBe(false);
  });
});
