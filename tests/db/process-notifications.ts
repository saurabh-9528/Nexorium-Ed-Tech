import { localRepository, sql } from "./notification-postgres";
import { processOutboxBatch } from "../../src/modules/notifications/services/notification-outbox.service";

async function main() {
  await sql("select 1");
  const summary = await processOutboxBatch({
    repo: localRepository(),
    emailProvider: { providerName: "noop-local", sendEmail: async () =>
      ({ provider: "noop-local", messageId: null, sent: false }) },
  }, { batchSize: 5, leaseSeconds: 60 });
  process.stdout.write(JSON.stringify(summary) + "\n");
  if (summary.failed || summary.claimed !== summary.accepted + summary.skipped + summary.retryScheduled) process.exitCode = 1;
}
main().catch(() => {
  console.error("Worker unavailable. Check the isolated PostgreSQL test configuration.");
  process.exitCode = 1;
});
