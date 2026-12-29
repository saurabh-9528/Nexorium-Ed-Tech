import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { searchCollegesMock } = vi.hoisted(() => ({
  searchCollegesMock: vi.fn(),
}));

vi.mock("@/modules/colleges/services/colleges.service", () => ({
  searchColleges: searchCollegesMock,
}));

import {
  COLLEGE_SEARCH_RATE_LIMIT_MAX_REQUESTS,
  GET,
} from "@/app/api/v1/colleges/route";
import { resetRateLimiterForTest } from "@/shared/lib/rate-limit";

function makeRequest(
  query = "",
  headers: Record<string, string> = { "x-real-ip": "203.0.113.10" }
): NextRequest {
  return new NextRequest(`http://127.0.0.1:3000/api/v1/colleges${query}`, {
    method: "GET",
    headers,
  });
}

describe("GET /api/v1/colleges public search route hardening", () => {
  beforeEach(() => {
    searchCollegesMock.mockReset();
    searchCollegesMock.mockResolvedValue({ items: [], total: 0 });
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    resetRateLimiterForTest();
  });

  it("validates input and returns public search results with pagination metadata", async () => {
    searchCollegesMock.mockResolvedValue({
      items: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          name: "Sunrise Institute",
          normalizedName: "sunrise institute",
          state: "Karnataka",
          district: "Bengaluru",
          isPartner: false,
          allowedEmailDomains: [],
          isActive: true,
        },
      ],
      total: 1,
    });

    const res = await GET(
      makeRequest("?q=%20Sunrise%20&isPartner=false&page=2&limit=10")
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(searchCollegesMock).toHaveBeenCalledWith({
      q: "Sunrise",
      isPartner: false,
      page: 2,
      limit: 10,
    });
    expect(body).toMatchObject({
      success: true,
      data: [expect.objectContaining({ name: "Sunrise Institute" })],
      meta: { pagination: { page: 2, limit: 10, total: 1 } },
    });
  });

  it("rejects oversized pages, oversized page sizes, long input, and unknown params before DB access", async () => {
    const badQueries = [
      "?page=1001",
      "?limit=51",
      `?q=${"q".repeat(201)}`,
      `?state=${"s".repeat(101)}`,
      "?unexpected=value",
    ];

    for (const query of badQueries) {
      const res = await GET(makeRequest(query));
      const body = await res.json();
      expect(res.status).toBe(400);
      expect(body.success).toBe(false);
      expect(body.error.code).toBe("VALIDATION_ERROR");
    }
    expect(searchCollegesMock).not.toHaveBeenCalled();
  });

  it("allows up to the configured page limit and rejects the next page", async () => {
    const accepted = await GET(makeRequest("?page=1000&limit=50"));
    expect(accepted.status).toBe(200);

    const rejected = await GET(makeRequest("?page=1001"));
    expect(rejected.status).toBe(400);
  });

  it("rate limits repeated public searches per client IP and isolates other clients", async () => {
    const ip = "198.51.100.20";
    for (let i = 0; i < COLLEGE_SEARCH_RATE_LIMIT_MAX_REQUESTS; i += 1) {
      const res = await GET(makeRequest("?q=institute", { "x-real-ip": ip }));
      expect(res.status).toBe(200);
    }

    const limited = await GET(makeRequest("?q=institute", { "x-real-ip": ip }));
    const limitedBody = await limited.json();
    expect(limited.status).toBe(429);
    expect(limitedBody.success).toBe(false);
    expect(limitedBody.error.code).toBe("RATE_LIMITED");
    expect(searchCollegesMock).toHaveBeenCalledTimes(
      COLLEGE_SEARCH_RATE_LIMIT_MAX_REQUESTS
    );

    const otherClient = await GET(
      makeRequest("?q=institute", { "x-real-ip": "198.51.100.21" })
    );
    expect(otherClient.status).toBe(200);
  });

  it("returns a production-safe generic error without leaking internal details", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    searchCollegesMock.mockRejectedValueOnce(
      new Error(
        "Failed to search colleges: relation \"public.colleges\" SQLSTATE 42P01 at postgresql://secret"
      )
    );

    const res = await GET(makeRequest("?q=institute"));
    const body = await res.json();
    const serialized = JSON.stringify(body);

    expect(res.status).toBe(500);
    expect(body).toMatchObject({
      success: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred. Please try again later.",
        details: null,
      },
    });
    expect(serialized).not.toContain("SQLSTATE");
    expect(serialized).not.toContain("postgresql://");
    expect(serialized).not.toContain("relation");
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
