import { describe, expect, it } from "vitest";
import { scrubAuditMetadata } from "@/shared/lib/audit-logger";

describe("audit-logger: scrubAuditMetadata", () => {
  it("redacts sensitive keys and raw email addresses recursively", () => {
    const input = {
      fromStatus: "pending_review",
      toStatus: "rejected",
      reason: "Blurry ID card submitted by student@example.edu.in",
      password: "super-secret-password",
      razorpay_signature: "hmac_12345",
      nested: {
        id_proof_url: "https://signed.example.com/file.pdf",
        phone: "+919876543210",
        collegeId: "col_123",
      },
    };

    const scrubbed = scrubAuditMetadata(input) as Record<string, unknown>;

    expect(scrubbed.fromStatus).toBe("pending_review");
    expect(scrubbed.toStatus).toBe("rejected");
    expect(scrubbed.reason).toBe("Blurry ID card submitted by [REDACTED_EMAIL]");
    expect(scrubbed.password).toBe("[REDACTED]");
    expect(scrubbed.razorpay_signature).toBe("[REDACTED]");
    expect((scrubbed.nested as Record<string, unknown>).id_proof_url).toBe("[REDACTED]");
    expect((scrubbed.nested as Record<string, unknown>).phone).toBe("[REDACTED]");
    expect((scrubbed.nested as Record<string, unknown>).collegeId).toBe("col_123");
  });
});
