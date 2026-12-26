import { beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import * as admin from "@/shared/lib/supabase/admin";
import * as mail from "@/shared/lib/email/resend.adapter";
import { GET, POST } from "@/app/api/internal/notifications/process/route";
import { literal, localClient, localRepository, sql } from "../../../../tests/db/notification-postgres";
import { enqueueNotificationEvent, enqueueNotificationDeliveries } from "../services/notification-enqueue.service";
import { processOutboxBatch } from "../services/notification-outbox.service";
import type { EmailProvider } from "@/shared/lib/email/types";
import type { NotificationEvent } from "../services/notification-content";

const repo = localRepository();
const a = randomUUID(), b = randomUUID();
const ok = { sent: true, provider: "mock", messageId: "synthetic-1" };
const send = vi.fn<EmailProvider["sendEmail"]>(async () => ok);
function event(channels: NotificationEvent["channels"] = ["email"]): NotificationEvent {
  return { eventType: "auth.account.welcome", sourceId: a, occurrenceId: randomUUID(),
    recipientIds:[a], channels, actionUrl:"/dashboard", title:"Welcome", message:"Hello",
    variables:{name:"Synthetic"} };
}
const enqueue = (e = event()) => enqueueNotificationEvent(e,repo);
const run = (batchSize=5) => processOutboxBatch({repo,emailProvider:{providerName:"mock",sendEmail:send}}, {batchSize});
const identity = (e: NotificationEvent) => [e.eventType,e.occurrenceId,a,"email"].join(":");
const where = (e: NotificationEvent) => " where idempotency_key=" + literal(identity(e));
const owner = (id: string) => "set role authenticated; set request.jwt.claim.sub=" + literal(id) + "; ";
const notice = "select count(*) from public.notifications";
const table = "public.notification_outbox";
const expire = (id: string) => sql(`update ${table} set locked_until=now()-interval '1 second' where id='${id}'`);

describe.skipIf(!process.env.NEXORIUM_TEST_DATABASE_URL || process.env.NEXORIUM_ISOLATED_OUTBOX !== "1")("C1 isolated worker", () => {
  beforeAll(async () => {
    // Require a dedicated, empty worker database. No shared queue resets.
    expect(await sql("select count(*) from public.notification_outbox")).toBe("0");
    await sql(`insert into auth.users(id,email,email_confirmed_at) values
      ('${a}','${a}@example.invalid',now()), ('${b}','${b}@example.invalid',now());
      grant usage on schema auth to authenticated;
      grant select,update on public.notifications to authenticated;`);
  });

  it("TC-002 TC-003 TC-004 TC-005 TC-006 concurrent occurrence identity", async () => {
    const e = {...event(["in_app","email"]),recipientIds:[a,b,a]};
    const results = await Promise.all([enqueue(e), enqueue(e)]);
    expect(results.map(r => r.inserted).sort()).toEqual([0,4]);
    expect(results.map(r => r.deduplicated).sort()).toEqual([0,4]);
    expect(await enqueue({...e,occurrenceId:randomUUID()})).toEqual({inserted:4,deduplicated:0});
    expect(await sql("select count(distinct (recipient_user_id,delivery_channel)) from "+table)).toBe("4");
    expect(await run(10)).toMatchObject({claimed:8,accepted:8});
  },30000);

  it("rejects suspended recipients and hides database errors", async () => {
    const id = randomUUID();
    await sql(`insert into auth.users(id,email) values ('${id}','${id}@example.invalid');
      update public.profiles set account_status='suspended' where id='${id}'`);
    await expect(enqueue({...event(),recipientIds:[a,id]})).rejects.toThrow("OUTBOX_DATABASE_FAILURE");
    expect((await run()).claimed).toBe(0);
  });

  it("TC-035 runs scheduled and manual handlers against durable work", async () => {
    const client = localClient();
    const mockAdmin = vi.spyOn(admin, "getSupabaseAdminClient").mockReturnValue(client);
    const mockMail = vi.spyOn(mail, "getEmailProvider").mockReturnValue({providerName:"mock",sendEmail:send});
    const secret = randomUUID();
    vi.stubEnv("CRON_SECRET",secret);
    try {
      await enqueue(event(["in_app","email"]));
      const request = (method: string) => new Request("http://localhost/api/internal/notifications/process", {
        method, headers:{ authorization:"Bearer "+secret },
      });
      const response = await GET(request("GET"));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({claimed:2,processed:2,accepted:2,failed:0,retryScheduled:0,skipped:0});
      expect(await (await POST(request("POST"))).json()).toMatchObject({claimed:0});
    } finally {
      mockAdmin.mockRestore();
      mockMail.mockRestore();
      vi.unstubAllEnvs();
    }
  }, 30000);

  it("TC-011 TC-025 TC-026 TC-027 TC-028 rotates ownership after interruption", async () => {
    const e = event();
    await enqueue(e);
    const first = (await repo.claimBatch(1,60))[0]!;
    expect(first).toMatchObject({attemptCount:1,recipientUserId:a,deliveryStatus:"processing",idempotencyKey:identity(e)});
    await expire(first.id);
    const finish = (token:string) => repo.markStatus(first.id,token,{status:"failed",lastErrorCode:"TEST"});
    expect(await finish(first.processingToken!)).toBe(false);
    const next = (await repo.claimBatch(1,60))[0]!;
    expect(next.attemptCount).toBe(2);
    expect(next.processingToken).not.toEqual(first.processingToken);
    expect(await repo.getRecipientEmail(a,first.id,first.processingToken!)).toBeNull();
    expect(await finish(first.processingToken!)).toBe(false);
    expect(await finish(next.processingToken!)).toBe(true);
    expect(await repo.findByIdentity(identity(e))).toMatchObject({status:"failed",attempts:2});
  });

  it("TC-014 TC-015 TC-016 atomic insert survives lost completion response", async () => {
    const e = {...event(["in_app"]),title:"Lost response"};
    await enqueue(e);
    const row = (await repo.claimBatch(1,60))[0]!;
    const finish = () => repo.markStatus(row.id,row.processingToken!,{status:"accepted"});
    await expect(finish().then(() => {throw Error("response lost");})).rejects.toThrow("response lost");
    await sql(owner(a)+"update public.notifications set is_read=true where title='Lost response'");
    expect(await finish()).toBe(false);
    expect((await enqueue(e)).inserted).toBe(0);
    expect((await run()).claimed).toBe(0);
    expect(await sql("select count(*)||':'||bool_and(is_read) from public.notifications where title='Lost response'")).toBe("1:true");
  });

  it("TC-018 TC-019 skips noop and absent address", async () => {
    const e = event();
    await enqueue(e);
    send.mockResolvedValueOnce({sent:false,provider:"noop-local",messageId:null});
    expect((await run()).skipped).toBe(1);
    await enqueue();
    const missing = vi.spyOn(repo,"getRecipientEmail").mockResolvedValueOnce(null);
    try { expect((await run()).skipped).toBe(1); } finally { missing.mockRestore(); }
    expect(await sql("select count(*) from "+table+" where last_error_code in ('RECIPIENT_EMAIL_MISSING','PROVIDER_NOT_CONFIGURED')")).toBe("2");
  });

  it("TC-021 TC-023 stops permanent failures and exhausts fifth attempt", async () => {
    const e = event();
    await enqueue(e);
    send.mockResolvedValueOnce({...ok,sent:false,failure:"permanent"});
    expect((await run()).failed).toBe(1);
    expect(await sql("select last_error_code from "+table+where(e))).toBe("PROVIDER_REJECTED");
    const last = event();
    await enqueue(last);
    await sql("update "+table+" set attempt_count=4"+where(last));
    send.mockResolvedValueOnce({...ok,sent:false,failure:"temporary"});
    expect((await run()).failed).toBe(1);
    expect(await sql("select last_error_code from "+table+where(last))).toBe("RETRY_EXHAUSTED");
    expect((await run()).claimed).toBe(0);
  });

  it("TC-031 TC-032 quarantines timeout and acceptance with lost DB write", async () => {
    send.mockClear();
    const e = event();
    await enqueue(e);
    send.mockRejectedValueOnce(new DOMException("timeout","TimeoutError"));
    expect((await run()).failed).toBe(1);
    const lost = event();
    await enqueue(lost);
    const mark = vi.spyOn(repo,"markStatus").mockRejectedValueOnce(Error("storage offline"));
    try { expect((await run()).accepted).toBe(0); } finally { mark.mockRestore(); }
    const current = await repo.findByIdentity(identity(lost));
    expect(current?.status).toBe("processing");
    await expire(current!.id);
    expect((await run()).claimed).toBe(0);
    expect(send).toHaveBeenCalledTimes(2);
    expect(await sql("select count(*) from "+table+" where delivery_status='failed' and last_error_code='OUTCOME_UNKNOWN'")).toBe("2");
  });

  it("TC-033 TC-044 isolates malformed work and drains", async () => {
    const bad = event();
    await enqueue(bad);
    await sql("update "+table+" set payload='[]'"+where(bad));
    await enqueue(event(["in_app"]));
    expect(await run()).toMatchObject({failed:1,accepted:1});
    expect(await run()).toEqual({claimed:0,accepted:0,skipped:0,failed:0,retryScheduled:0});
  });

  it("TC-038 TC-039 TC-040 enforces actual SQL permissions", async () => {
    const calls = ["claim_notification_outbox_batch(1,60)", "enqueue_notification_deliveries('[]')",
      "notification_delivery_status('test')", "begin_notification_email(null,null)",
      "finish_notification_delivery(null,null,'accepted',null,null,null)"];
    for (const role of ["anon","authenticated"]) {
      for (const stmt of ["select * from "+table,"delete from "+table+" where false",
        ...calls.map(c=>"select public."+c)]) {
        await expect(sql("set role "+role+"; "+stmt)).rejects.toThrow("LOCAL_SQL_FAILED");
      }
      expect(await sql(`select bool_and(not has_function_privilege('${role}',oid,'execute'))
        from pg_proc where proname in ('claim_notification_outbox_batch','enqueue_notification_deliveries',
          'notification_delivery_status','begin_notification_email','finish_notification_delivery')`)).toBe("t");
    }
    await expect(sql("set role anon; "+notice)).rejects.toThrow();
    expect(await sql(owner(b)+notice+" where recipient_id='"+a+"'")).toBe("0");
    expect(await sql(owner(b)+"update public.notifications set is_read=true where recipient_id='"+a+"' returning id")).toBe("");
    expect(await sql("set role service_role; select count(*) from public.claim_notification_outbox_batch(1,60)")).toBe("0");
  },30000);

  it("TC-017 TC-020 TC-022 TC-024 TC-041 TC-042 TC-043 TC-045 completes the synthetic lifecycle", async () => {
    send.mockClear();
    const e = {...event(["in_app","email"]),title:"Lifecycle"};
    const unread = () => sql(owner(a)+notice+" where not is_read");
    const before = Number(await unread());
    await enqueue(e);
    expect(await run()).toMatchObject({claimed:2,accepted:2});
    expect(await sql(owner(a)+"select message||action_url from public.notifications where title='Lifecycle'")).toBe("Hello/dashboard");
    expect(Number(await unread())).toBe(before+1);
    await sql(owner(a)+"update public.notifications set is_read=true,read_at=now() where title='Lifecycle'");
    expect((await enqueue(e)).deduplicated).toBe(2);
    expect((await run()).claimed).toBe(0);
    expect(Number(await unread())).toBe(before);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0].html).toContain("Synthetic");
    expect(await sql("select provider_message_id from "+table+where(e))).toBe("synthetic-1");
    const retry = event();
    await enqueue(retry);
    send.mockResolvedValueOnce({...ok,sent:false,failure:"temporary"});
    expect((await run()).retryScheduled).toBe(1);
    expect(await sql("select next_attempt_at>=updated_at+interval '60 seconds' from "+table+where(retry))).toBe("t");
    expect((await run()).claimed).toBe(0);
    await sql("update "+table+" set next_attempt_at=now()"+where(retry));
    expect((await run()).accepted).toBe(1);
    expect(send.mock.calls[1]![0].idempotencyKey).toBe(send.mock.calls[2]![0].idempotencyKey);
    expect(await repo.findByIdentity(identity(retry))).toMatchObject({attempts:2,status:"accepted"});
  },30000);

  for (const workers of [2,5,10]) for (const count of [1,10,50]) {
    it(`TC-029 TC-030 ${workers} workers / ${count} deliveries`, async () => {
      const title = randomUUID();
      const events = Array.from({length:count}, (_,i) => ({
        ...event([i%2===0 ? "email" : "in_app"]), title, sourceId:title,
        recipientIds:[i%4<2?a:b],
      }));
      expect((await enqueueNotificationDeliveries(events, repo)).inserted).toBe(count);
      const ids: string[] = [], calls: string[] = [];
      const mock: EmailProvider = {providerName:"mock",sendEmail:async input => {
        calls.push(input.idempotencyKey!);
        if (count>1 && calls.length===1) return {...ok,sent:false,failure:"temporary",retryAfterSeconds:3600};
        if (count>1 && calls.length===2) return {...ok,sent:false,failure:"permanent"};
        return ok;
      }};
      const results = await Promise.all(Array.from({length:workers},async () => {
        const instance = localRepository();
        const claim = instance.claimBatch.bind(instance);
        vi.spyOn(instance,"claimBatch").mockImplementation(async (batch,lease) => {
          const rows = await claim(batch,lease);
          ids.push(...rows.map(r => r.id));
          return rows;
        });
        const summaries = [];
        for (let round=0; round<10; round++) {
          const result = await processOutboxBatch({repo:instance,emailProvider:mock},{batchSize:5});
          summaries.push(result);
          if (!result.claimed) break;
        }
        return summaries;
      }));
      const notices = Number(await sql(notice+" where title='"+title+"'"));
      const final = await sql(`select count(*) filter(where delivery_status='accepted'),
        count(*) filter(where delivery_status='retry_scheduled'),count(*) filter(where delivery_status='failed')
        from public.notification_outbox where payload->>'sourceId'='${title}'`);
      const expected = count>1 ? 1 : 0;
      expect(results.flat().reduce((n,r)=>n+r.claimed,0)).toBe(count);
      expect(ids).toHaveLength(count);
      expect(new Set(ids).size).toBe(count);
      expect(notices).toBe(Math.floor(count/2));
      expect(calls).toHaveLength(Math.ceil(count/2));
      expect(new Set(calls).size).toBe(calls.length);
      expect(final).toBe([count-2*expected,expected,expected].join("|"));
      process.stdout.write(["matrix",workers,count,ids.length,new Set(ids).size,notices,calls.length,final].join(" ")+"\n");
    },90000);
  }
});
