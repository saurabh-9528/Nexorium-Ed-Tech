import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  admin: null as unknown as Record<string, unknown>,
}));

vi.mock("@/shared/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => hoisted.admin,
}));

import { SupabaseCollegesRepository } from "@/modules/colleges/repositories/colleges.repository";

interface FakeResult {
  data: unknown;
  error: unknown;
  count?: number | null;
}

interface FakeBuilder extends PromiseLike<FakeResult> {
  eq: (...args: unknown[]) => FakeBuilder;
  ilike: (...args: unknown[]) => FakeBuilder;
  is: (...args: unknown[]) => FakeBuilder;
  in: (...args: unknown[]) => FakeBuilder;
  or: (expr: string) => FakeBuilder;
  order: (...args: unknown[]) => FakeBuilder;
  range: (from: number, to: number) => FakeBuilder;
  maybeSingle: () => Promise<FakeResult>;
  single: () => Promise<FakeResult>;
}

function makeBuilder(result: FakeResult, capture: { selects: string[]; ors: string[] }) {
  const builder: FakeBuilder = {
    eq: () => builder,
    ilike: () => builder,
    is: () => builder,
    in: () => builder,
    or: (expr: string) => {
      capture.ors.push(expr);
      return builder;
    },
    order: () => builder,
    range: () => builder,
    maybeSingle: async () => {
      const data = Array.isArray(result.data) ? result.data[0] ?? null : result.data;
      return { data, error: result.error, count: result.count ?? null };
    },
    single: async () => {
      const data = Array.isArray(result.data) ? result.data[0] ?? null : result.data;
      return { data, error: result.error, count: result.count ?? null };
    },
    then: (onFulfilled, onRejected) =>
      Promise.resolve({
        data: result.data,
        error: result.error,
        count: result.count ?? null,
      }).then(onFulfilled, onRejected),
  };
  return builder;
}

function setupAdmin(options: {
  rpc: (name: string, params: Record<string, unknown>) => Promise<FakeResult>;
  fromResult: FakeResult;
}) {
  const state = {
    rpcCalls: [] as Array<{ name: string; params: Record<string, unknown> }>,
    selects: [] as string[],
    ors: [] as string[],
  };
  hoisted.admin = {
    rpc: async (name: string, params: Record<string, unknown>) => {
      state.rpcCalls.push({ name, params });
      return options.rpc(name, params);
    },
    from: (table: string) => {
      expect(table).toBe("colleges");
      return {
        select: (columns: string) => {
          state.selects.push(columns);
          return makeBuilder(options.fromResult, state);
        },
      };
    },
  };
  return state;
}

function baseFilters(overrides: Record<string, unknown> = {}) {
  return {
    page: 3,
    limit: 20,
    ...overrides,
  } as import("@/modules/colleges/schemas/colleges.schema").SearchCollegesQuery;
}

describe("SupabaseCollegesRepository hardening", () => {
  beforeEach(() => {
    hoisted.admin = null as unknown as Record<string, unknown>;
  });

  it("preserves accurate total when RPC offset is past the last row", async () => {
    const repo = new SupabaseCollegesRepository();
    const state = setupAdmin({
      rpc: async (_name, params) => {
        if (params.p_offset === 40) {
          return { data: [], error: null };
        }
        expect(params.p_limit).toBe(1);
        expect(params.p_offset).toBe(0);
        return {
          data: [{ total_count: 42, id: "11111111-1111-4111-8111-111111111111" }],
          error: null,
        };
      },
      fromResult: { data: [], error: null, count: 0 },
    });

    const result = await repo.searchColleges(
      baseFilters({ q: "institute", state: "Delhi" })
    );

    expect(result).toEqual({ items: [], total: 42 });
    expect(state.rpcCalls).toHaveLength(2);
    expect(state.rpcCalls[0]?.params).toMatchObject({
      p_q: "institute",
      p_state: "Delhi",
      p_limit: 20,
      p_offset: 40,
    });
    expect(state.rpcCalls[1]?.params).toMatchObject({
      p_q: "institute",
      p_state: "Delhi",
      p_limit: 1,
      p_offset: 0,
    });
  });

  it("never exposes partner email domains in RPC search results", async () => {
    const repo = new SupabaseCollegesRepository();
    setupAdmin({
      rpc: async () => ({
        data: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            name: "Alpha Institute",
            normalized_name: "alpha institute",
            aishe_code: "C-1",
            university_name: "State University",
            state: "Delhi",
            district: "New Delhi",
            city: null,
            is_partner: true,
            is_active: true,
            allowed_email_domains: ["private-partner.edu"],
            institution_category: "college",
            institution_type: null,
            management_type: null,
            university_aishe_code: null,
            website_url: null,
            establishment_year: null,
            rank_score: 10,
            sim_score: 1,
            total_count: 1,
          },
        ],
        error: null,
      }),
      fromResult: { data: [], error: null, count: 0 },
    });

    const result = await repo.searchColleges(baseFilters({ page: 1 }));
    expect(result.total).toBe(1);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.allowedEmailDomains).toEqual([]);
  });

  it("sanitizes fallback .or() filter input and skips empty search terms", async () => {
    const repo = new SupabaseCollegesRepository();
    const state = setupAdmin({
      rpc: async () => ({ data: null, error: { message: "function missing" } }),
      fromResult: { data: [], error: null, count: 0 },
    });

    await repo.searchColleges(
      baseFilters({ q: "St. Xavier's, (C-42)%\n", page: 1 })
    );
    expect(state.ors).toEqual([
      "normalized_name.ilike.%st xavier s c-42%,aishe_code.ilike.%StXaviersC-42%",
    ]);

    state.ors.length = 0;
    await repo.searchColleges(baseFilters({ q: ",)(", page: 1 }));
    expect(state.ors).toEqual([]);

    // Fallback public projection never selects private email domains.
    expect(state.selects.length).toBeGreaterThan(0);
    expect(state.selects[0]).not.toContain("allowed_email_domains");
  });

  it("uses an internal projection including allowed_email_domains for getCollegeById", async () => {
    const repo = new SupabaseCollegesRepository();
    const state = setupAdmin({
      rpc: async () => ({ data: [], error: null }),
      fromResult: {
        data: {
          id: "11111111-1111-4111-8111-111111111111",
          name: "Partner College",
          normalized_name: "partner college",
          aishe_code: null,
          university_name: null,
          state: "Delhi",
          district: "New Delhi",
          city: null,
          is_partner: true,
          is_active: true,
          allowed_email_domains: ["partner.edu"],
          institution_category: "standalone",
          institution_type: null,
          management_type: null,
          university_aishe_code: null,
          website_url: null,
          establishment_year: null,
        },
        error: null,
      },
    });

    const college = await repo.getCollegeById(
      "11111111-1111-4111-8111-111111111111"
    );
    expect(state.selects[0]).toContain("allowed_email_domains");
    expect(college?.allowedEmailDomains).toEqual(["partner.edu"]);
  });
});
