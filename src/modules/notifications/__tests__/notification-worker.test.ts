import { describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { GET, POST } from "@/app/api/internal/notifications/process/route";
import { invokeWorker } from "../services/notification-worker";
import { SupabaseNotificationOutboxRepository } from "../repositories/notification-outbox.repository";
import { enqueueNotificationEvent } from "../services/notification-enqueue.service";
import { processOutboxBatch } from "../services/notification-outbox.service";
import { ResendEmailProvider } from "@/shared/lib/email/resend.adapter";
import { randomUUID } from "node:crypto";

function adapter(body: unknown) {
  const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => Response.json(body));
  const client = createClient("http://127.0.0.1:1", "synthetic", { global: { fetch } });
  return { repo: new SupabaseNotificationOutboxRepository(() => client), fetch };
}
const event = {
  eventType: "auth.account.welcome" as const, occurrenceId: "signup-1", sourceId: "user-1",
  recipientIds: [randomUUID()], channels: ["email" as const], title: "Welcome", message: "Hello",
  actionUrl: "/dashboard", variables: { name: "Test" },
};
const secret = "synthetic-worker-test";
const request = (token: string) => new Request("http://localhost/", { headers: { authorization: "Bearer " + token } });
const empty = { claimed: 0, failed: 0, skipped: 0, retryScheduled: 0, accepted: 0 };

describe("notification infrastructure", () => {
  it("TC-001 initializes lazily", () => {
    const client = vi.fn();
    expect(new SupabaseNotificationOutboxRepository(client)).toBeInstanceOf(SupabaseNotificationOutboxRepository);
    expect(client).not.toHaveBeenCalled();
  });
  it("TC-007 bounds expanded deliveries", async () => {
    const { repo, fetch } = adapter(100);
    const recipientIds = Array.from({length:100}, () => randomUUID());
    await expect(enqueueNotificationEvent({ ...event, recipientIds }, repo)).resolves.toMatchObject({ inserted:100 });
    await expect(enqueueNotificationEvent({ ...event, recipientIds, channels:["email","in_app"] }, repo)).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("TC-008 rejects empty audience", async () => {
    await expect(enqueueNotificationEvent({ ...event, recipientIds: [] })).rejects.toThrow("INVALID_NOTIFICATION_EVENT");
  });
  it("TC-009 rejects missing metadata and unsafe destinations", async () => {
    for (const change of [{ occurrenceId: "" }, { sourceId: "" }, { actionUrl:"//external.invalid" },
      { actionUrl:"/dashboard/../admin" }, { variables: {} }]) {
      await expect(enqueueNotificationEvent({ ...event, ...change })).rejects.toThrow("INVALID_NOTIFICATION_EVENT");
    }
  });
  it("TC-010 TC-012 calls claim with named arguments and accepts an empty set", async () => {
    const { repo, fetch } = adapter([]);
    expect(await repo.claimBatch(5,60)).toEqual([]);
    const [url,init] = fetch.mock.calls[0]!;
    expect(String(url)).toContain("/rpc/claim_notification_outbox_batch");
    expect(JSON.parse(String(init?.body))).toEqual({ p_batch_size:5,p_lease_seconds:60 });
  });
  it("TC-013 refuses malformed response or missing ownership", async () => {
    for (const body of [null, {}, [{id:randomUUID(),delivery_status:"processing"}]]) {
      await expect(adapter(body).repo.claimBatch(1,60)).rejects.toThrow();
    }
  });
  it("TC-034 rejects invalid worker limits before I/O", async () => {
    const { repo, fetch } = adapter([]);
    for (const [batchSize,leaseSeconds] of [[0,60],[101,60],[1,4],[1,601],[2.5,30]]) {
      await expect(processOutboxBatch({repo,emailProvider:new ResendEmailProvider("")}, {batchSize,leaseSeconds})).rejects.toThrow();
    }
    expect(fetch).not.toHaveBeenCalled();
  });
  it("TC-035 authorizes once and returns counts only", async () => {
    const run = vi.fn(async () => ({ ...empty, private: "hidden" }));
    const response = await invokeWorker(request(secret), run, secret);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({...empty,processed:0});
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("TC-036 denies invalid bearer", async () => {
    const run = vi.fn();
    expect((await invokeWorker(request("incorrect"),run,secret)).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });
  it("TC-037 fails closed without secret", async () => {
    const run = vi.fn();
    expect((await invokeWorker(request(secret),run,"")).status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });
  it("guards both scheduled and manual routes before client creation", async () => {
    vi.stubEnv("CRON_SECRET",secret);
    try {
      expect((await GET(request("wrong"))).status).toBe(401);
      expect((await POST(request("wrong"))).status).toBe(401);
      const response = await invokeWorker(request(secret), async () => ({...empty,claimed:1}),secret);
      expect(response.status).toBe(503);
    } finally { vi.unstubAllEnvs(); }
  });
  it("honors provider throttling and keeps ambiguous replies uncertain", async () => {
    const mock = vi.fn();
    vi.stubGlobal("fetch", mock);
    try {
      const provider = new ResendEmailProvider("synthetic", "sender@example.invalid");
      for (const [status, failure] of [[429,"temporary"],[422,"permanent"],[502,"unknown"]] as const) {
        mock.mockResolvedValueOnce(new Response(null,{status, headers:{"retry-after":"180"}}));
        const result = await provider.sendEmail({to:"test@example.invalid",subject:"test",text:"demo",idempotencyKey:"test"});
        expect(result).toMatchObject({failure,retryAfterSeconds:180});
      }
      expect(mock.mock.calls[0]![1].headers["Idempotency-Key"]).toBe("test");
    } finally { vi.unstubAllGlobals(); }
  });
});
