import { describe, expect, it } from "vitest";
import {
  MAX_COLLEGE_SEARCH_LIMIT,
  MAX_COLLEGE_SEARCH_PAGE,
  searchCollegesQuerySchema,
} from "@/modules/colleges/schemas/colleges.schema";

describe("searchCollegesQuerySchema public search validation", () => {
  it("applies safe defaults and parses supported filters", () => {
    const parsed = searchCollegesQuerySchema.parse({
      q: "  Sunrise Institute  ",
      state: "  Karnataka ",
      isPartner: "true",
    });

    expect(parsed).toEqual({
      q: "Sunrise Institute",
      state: "Karnataka",
      isPartner: true,
      page: 1,
      limit: 20,
    });
  });

  it("accepts the documented maximum page, page size, and field lengths", () => {
    const parsed = searchCollegesQuerySchema.parse({
      state: "s".repeat(100),
      district: "d".repeat(100),
      city: "c".repeat(100),
      universityName: "u".repeat(200),
      institutionType: "t".repeat(120),
      managementType: "m".repeat(120),
      q: "q".repeat(200),
      page: String(MAX_COLLEGE_SEARCH_PAGE),
      limit: String(MAX_COLLEGE_SEARCH_LIMIT),
    });

    expect(parsed.page).toBe(MAX_COLLEGE_SEARCH_PAGE);
    expect(parsed.limit).toBe(MAX_COLLEGE_SEARCH_LIMIT);
  });

  it("rejects out-of-range page and page size values", () => {
    for (const page of [0, -1, 1.5, MAX_COLLEGE_SEARCH_PAGE + 1, "not-a-number"]) {
      expect(() => searchCollegesQuerySchema.parse({ page })).toThrow();
    }
    for (const limit of [0, -1, 1.5, MAX_COLLEGE_SEARCH_LIMIT + 1, "not-a-number"]) {
      expect(() => searchCollegesQuerySchema.parse({ limit })).toThrow();
    }
  });

  it("rejects overly long search fields and unknown query parameters", () => {
    expect(() => searchCollegesQuerySchema.parse({ state: "s".repeat(101) })).toThrow();
    expect(() => searchCollegesQuerySchema.parse({ district: "d".repeat(101) })).toThrow();
    expect(() => searchCollegesQuerySchema.parse({ city: "c".repeat(101) })).toThrow();
    expect(() => searchCollegesQuerySchema.parse({ universityName: "u".repeat(201) })).toThrow();
    expect(() => searchCollegesQuerySchema.parse({ institutionType: "t".repeat(121) })).toThrow();
    expect(() => searchCollegesQuerySchema.parse({ managementType: "m".repeat(121) })).toThrow();
    expect(() => searchCollegesQuerySchema.parse({ q: "q".repeat(201) })).toThrow();
    expect(() =>
      searchCollegesQuerySchema.parse({ unexpected: "value" })
    ).toThrow();
    expect(() =>
      searchCollegesQuerySchema.parse({ institutionCategory: "invalid" })
    ).toThrow();
    expect(() => searchCollegesQuerySchema.parse({ isPartner: "yes" })).toThrow();
  });
});
