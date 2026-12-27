import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as razorpayWebhookPost } from "@/app/api/v1/webhooks/razorpay/route";
import { GET as playbackGet } from "@/app/api/v1/courses/[courseId]/lessons/[lessonId]/playback/route";
import { ApiError } from "@/shared/lib/api-response";

vi.mock("@/modules/payments/services/payments.service", () => ({
  handleRazorpayWebhook: vi.fn(async (_raw: string, signature: string) => {
    if (!signature || signature === "invalid") {
      throw new ApiError(401, "UNAUTHORIZED", "Invalid webhook signature.");
    }
    return { status: "ok" };
  }),
}));

vi.mock("@/modules/auth/services/auth-guard.service", () => ({
  extractRequestMeta: () => ({ ipAddress: "127.0.0.1", userAgent: "vitest" }),
  requireAuth: vi.fn(async () => {
    throw new ApiError(401, "UNAUTHORIZED", "Authentication required.");
  }),
}));

vi.mock("@/modules/courses/services/courses.service", () => ({
  getLessonPlaybackAccess: vi.fn(async () => {
    throw new ApiError(404, "NOT_FOUND", "Course not found.");
  }),
}));

describe("Historical HTTP status mismatch reconciliations (QA-FIX-02)", () => {
  it("POST /api/v1/webhooks/razorpay returns 401 UNAUTHORIZED (not 400) for missing/invalid signature", async () => {
    const req = new NextRequest("http://127.0.0.1:3000/api/v1/webhooks/razorpay", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-razorpay-signature": "invalid" },
      body: "{}",
    });
    const res = await razorpayWebhookPost(req);
    expect(res.status).toBe(401);
    const json = (await res.json()) as { success: boolean; error: { code: string } };
    expect(json.success).toBe(false);
    expect(json.error.code).toBe("UNAUTHORIZED");
  });

  it("GET /api/v1/courses/.../playback returns 404 (not 401) for nonexistent course with private no-store headers", async () => {
    const cid = "11111111-1111-4111-8111-111111111111";
    const lid = "22222222-2222-4222-8222-222222222222";
    const req = new NextRequest(
      `http://127.0.0.1:3000/api/v1/courses/${cid}/lessons/${lid}/playback`
    );
    const res = await playbackGet(req, {
      params: Promise.resolve({ courseId: cid, lessonId: lid }),
    });
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("GET /api/v1/courses/.../playback returns 400 for malformed UUID params", async () => {
    const req = new NextRequest(
      "http://127.0.0.1:3000/api/v1/courses/bad-id/lessons/bad-id/playback"
    );
    const res = await playbackGet(req, {
      params: Promise.resolve({ courseId: "bad-id", lessonId: "bad-id" }),
    });
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
});
