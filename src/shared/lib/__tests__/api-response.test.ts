import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ApiError, formatSafeError } from "@/shared/lib/api-response";

describe("api-response: formatSafeError", () => {
  it("formats ApiError with exact status, code, and safe message", () => {
    const err = new ApiError(403, "FORBIDDEN", "Verification required.", {
      requiredStatus: "verified",
    });

    const formatted = formatSafeError(err, "req_test_123");

    expect(formatted.status).toBe(403);
    expect(formatted.body).toEqual({
      success: false,
      error: {
        code: "FORBIDDEN",
        message: "Verification required.",
        details: { requiredStatus: "verified" },
      },
      meta: { requestId: "req_test_123" },
    });
  });

  it("formats ZodError as 400 VALIDATION_ERROR without stack trace", () => {
    const schema = z.object({ email: z.string().email() });
    const parsed = schema.safeParse({ email: "invalid-email" });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const formatted = formatSafeError(parsed.error, "req_zod_1");

    expect(formatted.status).toBe(400);
    expect(formatted.body.error.code).toBe("VALIDATION_ERROR");
    expect(formatted.body.error.details).toEqual([
      { path: "email", message: "Invalid email address" },
    ]);
  });

  it("masks unknown internal errors and never leaks stack traces or DB details", () => {
    const rawError = new Error("password authentication failed for user postgres");
    const formatted = formatSafeError(rawError, "req_500");

    expect(formatted.status).toBe(500);
    expect(formatted.body.error.code).toBe("INTERNAL_ERROR");
    expect(formatted.body.error.message).toBe(
      "An unexpected error occurred. Please try again later."
    );
    expect(JSON.stringify(formatted.body)).not.toContain("postgres");
    expect(JSON.stringify(formatted.body)).not.toContain("Error:");
  });
});
