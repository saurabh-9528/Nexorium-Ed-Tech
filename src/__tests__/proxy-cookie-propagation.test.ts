import { NextRequest } from "next/server";
import type { CookieOptions } from "@supabase/ssr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { createServerClientMock } = vi.hoisted(() => ({
  createServerClientMock: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: createServerClientMock,
}));

import { proxy } from "../proxy";

const SYNTHETIC_URL = "https://synthetic-project.supabase.co";
const SYNTHETIC_ANON_KEY = "synthetic-anon-key";
const BASE_URL = "http://localhost:3000";

const ENV_KEYS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const;
const ORIGINAL_ENV: Record<(typeof ENV_KEYS)[number], string | undefined> = {
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
};

interface SupabaseCookie {
  name: string;
  value: string;
  options: CookieOptions;
}

interface SupabaseCookieMethods {
  getAll(): { name: string; value: string }[];
  setAll(cookies: SupabaseCookie[]): void;
}

interface SupabaseServerClientOptions {
  cookies: SupabaseCookieMethods;
}

interface AuthUser {
  id: string;
  email?: string;
  app_metadata?: Record<string, unknown>;
}

interface GetUserResult {
  data: { user: AuthUser | null };
  error?: unknown;
}

type AuthHandler = (
  options: SupabaseServerClientOptions
) => Promise<GetUserResult> | GetUserResult;

function mockSupabase(handler: AuthHandler) {
  createServerClientMock.mockImplementation(
    (_url: string, _key: string, options: SupabaseServerClientOptions) => ({
      auth: {
        getUser: async () => handler(options),
      },
    })
  );
}

function makeRequest(pathname: string, cookie?: string): NextRequest {
  const headers = new Headers();
  if (cookie) {
    headers.set("cookie", cookie);
  }
  return new NextRequest(new URL(pathname, BASE_URL), { headers });
}

function getSetCookieHeaders(response: Response): string[] {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }
  const raw = response.headers.get("set-cookie");
  return raw ? [raw] : [];
}

function expectRedirect(response: Response, expectedLocation: string): void {
  expect(response.status).toBe(307);
  expect(response.headers.get("location")).toBe(expectedLocation);
  expect(response.headers.get("x-middleware-next")).toBeNull();
}

beforeEach(() => {
  createServerClientMock.mockReset();
  process.env.NEXT_PUBLIC_SUPABASE_URL = SYNTHETIC_URL;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = SYNTHETIC_ANON_KEY;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const original = ORIGINAL_ENV[key];
    if (original === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = original;
    }
  }
  vi.restoreAllMocks();
});

describe("BUG-005 Supabase cookie propagation through Proxy redirects", () => {
  const protectedPaths = [
    "/dashboard",
    "/dashboard/profile",
    "/dashboard/courses",
    "/dashboard/onboarding",
    "/dashboard/admin/verifications",
  ];

  it.each(protectedPaths)(
    "propagates expired-cookie clearing instructions on anonymous %s redirect",
    async (pathname) => {
      const expiredAt = new Date("2020-01-01T00:00:00.000Z");
      mockSupabase((options) => {
        options.cookies.setAll([
          {
            name: "sb-synthetic-access",
            value: "",
            options: {
              path: "/",
              httpOnly: true,
              secure: true,
              sameSite: "lax",
              maxAge: 0,
            },
          },
          {
            name: "sb-synthetic-refresh",
            value: "",
            options: {
              path: "/",
              httpOnly: true,
              secure: true,
              sameSite: "lax",
              expires: expiredAt,
            },
          },
        ]);
        return { data: { user: null } };
      });

      const request = makeRequest(
        pathname,
        "sb-synthetic-access=expired-access; sb-synthetic-refresh=expired-refresh"
      );
      const response = await proxy(request);
      expectRedirect(response, `${BASE_URL}/login?next=${encodeURIComponent(pathname)}`);

      expect(request.cookies.get("sb-synthetic-access")?.value).toBe("");
      expect(request.cookies.get("sb-synthetic-refresh")?.value).toBe("");

      expect(response.cookies.getAll().map((cookie) => cookie.name).sort()).toEqual([
        "sb-synthetic-access",
        "sb-synthetic-refresh",
      ]);
      expect(response.cookies.get("sb-synthetic-access")).toMatchObject({
        name: "sb-synthetic-access",
        value: "",
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        maxAge: 0,
      });
      expect(response.cookies.get("sb-synthetic-refresh")).toMatchObject({
        name: "sb-synthetic-refresh",
        value: "",
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        expires: expiredAt,
      });
      expect(response.cookies.get("sb-synthetic-refresh")?.maxAge).toBeUndefined();

      const setCookies = getSetCookieHeaders(response);
      expect(setCookies).toHaveLength(2);
      const accessHeader = setCookies.find((header) =>
        header.startsWith("sb-synthetic-access=")
      );
      const refreshHeader = setCookies.find((header) =>
        header.startsWith("sb-synthetic-refresh=")
      );
      expect(accessHeader).toBeDefined();
      expect(refreshHeader).toBeDefined();
      expect(accessHeader).toContain("Max-Age=0");
      expect(accessHeader).not.toContain("sb-synthetic-refresh");
      expect(refreshHeader).toContain("Expires=Wed, 01 Jan 2020 00:00:00 GMT");
      expect(refreshHeader).not.toContain("Max-Age");
      expect(refreshHeader).not.toContain("sb-synthetic-access");
      for (const header of setCookies) {
        expect(header).toContain("Path=/");
        expect(header).toContain("HttpOnly");
        expect(header).toContain("Secure");
        expect(header).toContain("SameSite=lax");
      }
    }
  );

  it.each([
    { pathname: "/login", cookieName: "sb-synthetic-login" },
    { pathname: "/register", cookieName: "sb-synthetic-register" },
    { pathname: "/forgot-password", cookieName: "sb-synthetic-recovery" },
  ])(
    "propagates refreshed cookie on authenticated $pathname redirect",
    async ({ pathname, cookieName }) => {
      mockSupabase((options) => {
        options.cookies.setAll([
          {
            name: cookieName,
            value: "refreshed-synthetic",
            options: {
              path: "/",
              httpOnly: true,
              secure: true,
              sameSite: "lax",
              maxAge: 3600,
            },
          },
        ]);
        return { data: { user: { id: "synthetic-user" } } };
      });

      const request = makeRequest(pathname, `${cookieName}=stale-synthetic`);
      const response = await proxy(request);
      expectRedirect(response, `${BASE_URL}/dashboard`);

      expect(request.cookies.get(cookieName)?.value).toBe("refreshed-synthetic");
      expect(response.cookies.get(cookieName)).toMatchObject({
        name: cookieName,
        value: "refreshed-synthetic",
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        maxAge: 3600,
      });

      const setCookies = getSetCookieHeaders(response);
      expect(setCookies).toHaveLength(1);
      expect(setCookies[0]).toContain(`${cookieName}=refreshed-synthetic`);
      expect(setCookies[0]).toContain("Path=/");
      expect(setCookies[0]).toContain("HttpOnly");
      expect(setCookies[0]).toContain("Secure");
      expect(setCookies[0]).toContain("SameSite=lax");
      expect(setCookies[0]).toContain("Max-Age=3600");
    }
  );

  it("propagates multiple and chunked authentication cookies as separate Set-Cookie headers", async () => {
    const refreshedCookies: SupabaseCookie[] = [
      {
        name: "sb-synthetic-auth-token.0",
        value: "chunk-zero-synthetic",
        options: {
          path: "/",
          httpOnly: true,
          secure: true,
          sameSite: "lax",
          maxAge: 3600,
        },
      },
      {
        name: "sb-synthetic-auth-token.1",
        value: "chunk-one-synthetic",
        options: {
          path: "/",
          httpOnly: true,
          secure: true,
          sameSite: "lax",
          maxAge: 3600,
        },
      },
      {
        name: "sb-synthetic-auth-token-code-verifier",
        value: "verifier-synthetic",
        options: {
          path: "/",
          httpOnly: true,
          secure: true,
          sameSite: "lax",
          maxAge: 600,
        },
      },
    ];

    mockSupabase((options) => {
      options.cookies.setAll(refreshedCookies);
      return { data: { user: { id: "synthetic-user" } } };
    });

    const response = await proxy(makeRequest("/login"));
    expectRedirect(response, `${BASE_URL}/dashboard`);

    const expectedNames = refreshedCookies.map((cookie) => cookie.name).sort();
    expect(response.cookies.getAll().map((cookie) => cookie.name).sort()).toEqual(
      expectedNames
    );
    for (const cookie of refreshedCookies) {
      expect(response.cookies.get(cookie.name)).toMatchObject({
        name: cookie.name,
        value: cookie.value,
        path: "/",
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        maxAge: cookie.options.maxAge,
      });
    }

    const setCookies = getSetCookieHeaders(response);
    expect(setCookies).toHaveLength(3);
    expect(setCookies.map((header) => header.split("=")[0]).sort()).toEqual(expectedNames);
    for (const cookie of refreshedCookies) {
      const matchingHeaders = setCookies.filter((header) =>
        header.startsWith(`${cookie.name}=`)
      );
      expect(matchingHeaders).toHaveLength(1);
      expect(matchingHeaders[0]).toContain(`${cookie.name}=${cookie.value}`);
      expect(matchingHeaders[0]).toContain("Max-Age=");
      for (const otherCookie of refreshedCookies) {
        if (otherCookie.name !== cookie.name) {
          expect(matchingHeaders[0]).not.toContain(`${otherCookie.name}=`);
        }
      }
    }
  });

  it("preserves all supported cookie attributes on redirect responses", async () => {
    const expires = new Date("2027-01-08T00:00:00.000Z");
    mockSupabase((options) => {
      options.cookies.setAll([
        {
          name: "sb-synthetic-scoped",
          value: "synthetic-value",
          options: {
            path: "/dashboard",
            domain: "synthetic.nexorium.test",
            httpOnly: true,
            secure: true,
            sameSite: "strict",
            maxAge: 1800,
            partitioned: true,
            priority: "high",
          },
        },
        {
          name: "sb-synthetic-expiring",
          value: "synthetic-expiring",
          options: {
            path: "/auth",
            domain: "synthetic.nexorium.test",
            httpOnly: true,
            secure: true,
            sameSite: "none",
            expires,
          },
        },
      ]);
      return { data: { user: { id: "synthetic-user" } } };
    });

    const response = await proxy(makeRequest("/register"));
    expectRedirect(response, `${BASE_URL}/dashboard`);

    expect(response.cookies.get("sb-synthetic-scoped")).toMatchObject({
      name: "sb-synthetic-scoped",
      value: "synthetic-value",
      path: "/dashboard",
      domain: "synthetic.nexorium.test",
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      maxAge: 1800,
      partitioned: true,
      priority: "high",
    });
    expect(response.cookies.get("sb-synthetic-expiring")).toMatchObject({
      name: "sb-synthetic-expiring",
      value: "synthetic-expiring",
      path: "/auth",
      domain: "synthetic.nexorium.test",
      httpOnly: true,
      secure: true,
      sameSite: "none",
      expires,
    });
    expect(response.cookies.get("sb-synthetic-expiring")?.maxAge).toBeUndefined();

    const setCookies = getSetCookieHeaders(response);
    expect(setCookies).toHaveLength(2);
    const scopedHeader = setCookies.find((header) =>
      header.startsWith("sb-synthetic-scoped=")
    );
    const expiringHeader = setCookies.find((header) =>
      header.startsWith("sb-synthetic-expiring=")
    );
    expect(scopedHeader).toBeDefined();
    expect(expiringHeader).toBeDefined();
    expect(scopedHeader).toContain("Path=/dashboard");
    expect(scopedHeader).toContain("Domain=synthetic.nexorium.test");
    expect(scopedHeader).toContain("HttpOnly");
    expect(scopedHeader).toContain("Secure");
    expect(scopedHeader).toContain("SameSite=strict");
    expect(scopedHeader).toContain("Max-Age=1800");
    expect(scopedHeader).toContain("Partitioned");
    expect(scopedHeader).toContain("Priority=high");
    expect(expiringHeader).toContain("Path=/auth");
    expect(expiringHeader).toContain("Domain=synthetic.nexorium.test");
    expect(expiringHeader).toContain("HttpOnly");
    expect(expiringHeader).toContain("Secure");
    expect(expiringHeader).toContain("SameSite=none");
    expect(expiringHeader).toContain("Expires=Fri, 08 Jan 2027 00:00:00 GMT");
    expect(expiringHeader).not.toContain("Max-Age");
  });

  it("merges multiple setAll invocations and keeps the latest cookie values on redirects", async () => {
    mockSupabase((options) => {
      options.cookies.setAll([
        {
          name: "sb-synthetic-access",
          value: "intermediate-synthetic",
          options: {
            path: "/",
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            maxAge: 3600,
          },
        },
        {
          name: "sb-synthetic-extra",
          value: "first-batch-only-synthetic",
          options: {
            path: "/",
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            maxAge: 600,
          },
        },
      ]);
      options.cookies.setAll([
        {
          name: "sb-synthetic-access",
          value: "final-synthetic",
          options: {
            path: "/",
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            maxAge: 1800,
          },
        },
        {
          name: "sb-synthetic-refresh",
          value: "final-refresh-synthetic",
          options: {
            path: "/",
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            maxAge: 86400,
          },
        },
      ]);
      return { data: { user: { id: "synthetic-user" } } };
    });

    const request = makeRequest(
      "/forgot-password",
      "sb-synthetic-access=stale-synthetic"
    );
    const response = await proxy(request);
    expectRedirect(response, `${BASE_URL}/dashboard`);

    expect(request.cookies.get("sb-synthetic-access")?.value).toBe("final-synthetic");
    expect(request.cookies.get("sb-synthetic-extra")?.value).toBe(
      "first-batch-only-synthetic"
    );
    expect(request.cookies.get("sb-synthetic-refresh")?.value).toBe(
      "final-refresh-synthetic"
    );

    expect(response.cookies.getAll().map((cookie) => cookie.name).sort()).toEqual([
      "sb-synthetic-access",
      "sb-synthetic-extra",
      "sb-synthetic-refresh",
    ]);
    expect(response.cookies.get("sb-synthetic-access")).toMatchObject({
      value: "final-synthetic",
      maxAge: 1800,
    });
    expect(response.cookies.get("sb-synthetic-extra")).toMatchObject({
      value: "first-batch-only-synthetic",
      maxAge: 600,
    });
    expect(response.cookies.get("sb-synthetic-refresh")).toMatchObject({
      value: "final-refresh-synthetic",
      maxAge: 86400,
    });

    const setCookies = getSetCookieHeaders(response);
    expect(setCookies).toHaveLength(3);
    const accessHeader = setCookies.find((header) =>
      header.startsWith("sb-synthetic-access=")
    );
    expect(accessHeader).toContain("sb-synthetic-access=final-synthetic");
    expect(accessHeader).not.toContain("intermediate-synthetic");
  });

  it("merges multiple setAll invocations on normal responses and forwards updated request cookies", async () => {
    mockSupabase((options) => {
      options.cookies.setAll([
        {
          name: "sb-synthetic-access",
          value: "intermediate-synthetic",
          options: {
            path: "/",
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            maxAge: 3600,
          },
        },
        {
          name: "sb-synthetic-extra",
          value: "first-batch-only-synthetic",
          options: {
            path: "/",
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            maxAge: 600,
          },
        },
      ]);
      options.cookies.setAll([
        {
          name: "sb-synthetic-access",
          value: "final-synthetic",
          options: {
            path: "/",
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            maxAge: 1800,
          },
        },
        {
          name: "sb-synthetic-refresh",
          value: "final-refresh-synthetic",
          options: {
            path: "/",
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            maxAge: 86400,
          },
        },
      ]);
      return { data: { user: { id: "synthetic-user" } } };
    });

    const request = makeRequest(
      "/dashboard",
      "sb-synthetic-access=stale-synthetic; theme=dark"
    );
    const response = await proxy(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");

    expect(request.cookies.get("sb-synthetic-access")?.value).toBe("final-synthetic");
    expect(request.cookies.get("sb-synthetic-extra")?.value).toBe(
      "first-batch-only-synthetic"
    );
    expect(request.cookies.get("sb-synthetic-refresh")?.value).toBe(
      "final-refresh-synthetic"
    );
    expect(request.cookies.get("theme")?.value).toBe("dark");

    expect(response.cookies.getAll().map((cookie) => cookie.name).sort()).toEqual([
      "sb-synthetic-access",
      "sb-synthetic-extra",
      "sb-synthetic-refresh",
    ]);
    expect(response.cookies.get("sb-synthetic-access")).toMatchObject({
      value: "final-synthetic",
      maxAge: 1800,
    });
    expect(response.cookies.get("sb-synthetic-extra")).toMatchObject({
      value: "first-batch-only-synthetic",
      maxAge: 600,
    });
    expect(response.cookies.get("sb-synthetic-refresh")).toMatchObject({
      value: "final-refresh-synthetic",
      maxAge: 86400,
    });

    const forwardedCookie = response.headers.get("x-middleware-request-cookie") ?? "";
    expect(forwardedCookie).toContain("sb-synthetic-access=final-synthetic");
    expect(forwardedCookie).toContain("sb-synthetic-extra=first-batch-only-synthetic");
    expect(forwardedCookie).toContain("sb-synthetic-refresh=final-refresh-synthetic");
    expect(forwardedCookie).toContain("theme=dark");
    expect(forwardedCookie).not.toContain("intermediate-synthetic");

    const setCookies = getSetCookieHeaders(response);
    expect(setCookies).toHaveLength(3);
    expect(setCookies.map((header) => header.split("=")[0]).sort()).toEqual([
      "sb-synthetic-access",
      "sb-synthetic-extra",
      "sb-synthetic-refresh",
    ]);
  });

  it("does not add Set-Cookie headers to redirects when no cookies are updated", async () => {
    mockSupabase(() => ({ data: { user: null } }));
    const anonymousResponse = await proxy(makeRequest("/dashboard", "theme=dark"));
    expectRedirect(anonymousResponse, `${BASE_URL}/login?next=%2Fdashboard`);
    expect(anonymousResponse.headers.get("set-cookie")).toBeNull();
    expect(anonymousResponse.cookies.getAll()).toEqual([]);
    expect(getSetCookieHeaders(anonymousResponse)).toEqual([]);

    mockSupabase(() => ({ data: { user: { id: "synthetic-user" } } }));
    const authenticatedResponse = await proxy(makeRequest("/login", "theme=dark"));
    expectRedirect(authenticatedResponse, `${BASE_URL}/dashboard`);
    expect(authenticatedResponse.headers.get("set-cookie")).toBeNull();
    expect(authenticatedResponse.cookies.getAll()).toEqual([]);
    expect(getSetCookieHeaders(authenticatedResponse)).toEqual([]);
  });

  it("performs no external network requests while propagating cookies", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    mockSupabase((options) => {
      options.cookies.setAll([
        {
          name: "sb-synthetic-session",
          value: "synthetic-session",
          options: {
            path: "/",
            httpOnly: true,
            secure: true,
            sameSite: "lax",
            maxAge: 3600,
          },
        },
      ]);
      return { data: { user: { id: "synthetic-user" } } };
    });
    const redirectResponse = await proxy(makeRequest("/login"));
    expectRedirect(redirectResponse, `${BASE_URL}/dashboard`);
    expect(redirectResponse.cookies.get("sb-synthetic-session")?.value).toBe(
      "synthetic-session"
    );

    mockSupabase(() => ({ data: { user: null } }));
    const anonymousResponse = await proxy(makeRequest("/dashboard"));
    expectRedirect(anonymousResponse, `${BASE_URL}/login?next=%2Fdashboard`);

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
